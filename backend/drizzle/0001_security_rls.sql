-- Cryptographic and authentication schemas
CREATE SCHEMA extensions AUTHORIZATION neural_owner;
--> statement-breakpoint
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
--> statement-breakpoint
CREATE SCHEMA auth AUTHORIZATION neural_owner;
--> statement-breakpoint
CREATE SCHEMA auth_private AUTHORIZATION neural_owner;
--> statement-breakpoint

-- Private signing key, generated inside PostgreSQL
CREATE TABLE auth_private.signing_keys (
  id smallint PRIMARY KEY CHECK (id = 1),
  secret bytea NOT NULL
);
--> statement-breakpoint
INSERT INTO auth_private.signing_keys (id, secret)
VALUES (1, extensions.gen_random_bytes(32));
--> statement-breakpoint

-- Keep private authentication objects inaccessible to the API role
REVOKE ALL ON SCHEMA auth_private FROM PUBLIC, neural_runtime, neural_auth;
--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA auth_private FROM PUBLIC, neural_runtime, neural_auth;
--> statement-breakpoint
REVOKE ALL ON SCHEMA auth FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA auth TO neural_runtime;
--> statement-breakpoint
GRANT USAGE ON SCHEMA auth TO neural_auth;
--> statement-breakpoint


-- Restricted user lookup for password verification
CREATE FUNCTION auth.user_by_email(p_email text)
RETURNS TABLE (
  user_id uuid,
  password_hash text,
  disabled boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT
    u.id,
    u.password_hash,
    u.disabled_at IS NOT NULL
  FROM public.users AS u
  WHERE lower(u.email) = lower(p_email)
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth.user_by_email(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth.user_by_email(text) TO neural_auth;


-- Create sessions only for active accounts
CREATE FUNCTION auth.create_session(
  p_user_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  new_session_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64
     OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid session token hash';
  END IF;

  IF p_expires_at IS NULL
     OR p_expires_at <= v_now
     OR p_expires_at > v_now + interval '8 days' THEN
    RAISE EXCEPTION 'Invalid session expiration';
  END IF;

  INSERT INTO public.sessions (user_id, token_hash, expires_at)
  SELECT u.id, p_token_hash, p_expires_at
  FROM public.users AS u
  WHERE u.id = p_user_id
    AND u.disabled_at IS NULL
  RETURNING id INTO new_session_id;

  RETURN new_session_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth.create_session(uuid, text, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth.create_session(uuid, text, timestamptz) TO neural_auth;



-- Validate a session token and establish transaction-bound identity.
CREATE FUNCTION auth.authenticate_session(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid;
  v_session_id uuid;
  v_secret bytea;
  v_signature text;
BEGIN
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  PERFORM set_config('app.user_sig', '', true);

  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  SELECT s.user_id, s.id
  INTO v_user_id, v_session_id
  FROM public.sessions AS s
  JOIN public.users AS u ON u.id = s.user_id
  WHERE s.token_hash = p_token_hash
    AND s.expires_at > clock_timestamp()
    AND u.disabled_at IS NULL;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT secret INTO v_secret
  FROM auth_private.signing_keys
  WHERE id = 1;

  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Authentication signing key unavailable';
  END IF;

  v_signature := encode(
    extensions.hmac(
      convert_to(
        v_user_id::text || ':' || v_session_id::text || ':' ||
        pg_current_xact_id()::text,
        'UTF8'
      ),
      v_secret,
      'sha256'
    ),
    'hex'
  );

  PERFORM set_config('app.user_id', v_user_id::text, true);
  PERFORM set_config('app.session_id', v_session_id::text, true);
  PERFORM set_config('app.user_sig', v_signature, true);

  UPDATE public.sessions
  SET last_seen_at = clock_timestamp()
  WHERE id = v_session_id;

  RETURN true;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth.authenticate_session(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth.authenticate_session(text) TO neural_runtime;
--> statement-breakpoint


-- Return the authenticated user only when the transaction signature is valid.
CREATE FUNCTION auth.current_app_user_id()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid;
  v_session_id uuid;
  v_signature text;
  v_secret bytea;
  v_expected text;
BEGIN
  BEGIN
    v_user_id := nullif(current_setting('app.user_id', true), '')::uuid;
    v_session_id := nullif(current_setting('app.session_id', true), '')::uuid;
    v_signature := nullif(current_setting('app.user_sig', true), '');
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN NULL;
  END;

  IF v_user_id IS NULL OR v_session_id IS NULL OR v_signature IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT secret INTO v_secret
  FROM auth_private.signing_keys
  WHERE id = 1;

  IF v_secret IS NULL THEN
    RETURN NULL;
  END IF;

  v_expected := encode(
    extensions.hmac(
      convert_to(
        v_user_id::text || ':' || v_session_id::text || ':' ||
        pg_current_xact_id()::text,
        'UTF8'
      ),
      v_secret,
      'sha256'
    ),
    'hex'
  );

  IF v_signature <> v_expected THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.sessions AS s
    JOIN public.users AS u ON u.id = s.user_id
    WHERE s.id = v_session_id
      AND s.user_id = v_user_id
      AND s.expires_at > clock_timestamp()
      AND u.disabled_at IS NULL
  ) THEN
    RETURN NULL;
  END IF;

  RETURN v_user_id;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth.current_app_user_id() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth.current_app_user_id() TO neural_runtime;
--> statement-breakpoint


-- Revoke a session using its one-way token hash.
CREATE FUNCTION auth.revoke_session(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  deleted_count integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  DELETE FROM public.sessions
  WHERE token_hash = p_token_hash;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count > 0;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth.revoke_session(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth.revoke_session(text) TO neural_auth;
--> statement-breakpoint


-- Enable default-deny RLS on authentication tables.
REVOKE ALL ON TABLE public.users, public.sessions FROM neural_runtime;
--> statement-breakpoint
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Enforce user ownership on workspace records.
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.workspaces FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workspaces_user_isolation
ON public.workspaces
FOR ALL TO neural_runtime
USING (owner_id = auth.current_app_user_id())
WITH CHECK (owner_id = auth.current_app_user_id());
--> statement-breakpoint


-- Apply workspace ownership to all workspace-scoped records.
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.folders FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY folders_user_isolation
ON public.folders
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
--> statement-breakpoint

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.notes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notes_user_isolation
ON public.notes
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
--> statement-breakpoint

ALTER TABLE public.note_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.note_links FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY note_links_user_isolation
ON public.note_links
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
--> statement-breakpoint

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.calendar_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY calendar_events_user_isolation
ON public.calendar_events
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
--> statement-breakpoint

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.user_preferences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY user_preferences_user_isolation
ON public.user_preferences
FOR ALL TO neural_runtime
USING (user_id = auth.current_app_user_id())
WITH CHECK (user_id = auth.current_app_user_id());
--> statement-breakpoint
