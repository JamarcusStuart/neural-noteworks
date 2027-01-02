BEGIN;
SET LOCAL ROLE neural_owner;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION auth.desktop_session(parent_hash text,new_hash text,until_time timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account_id uuid; parent_expiry timestamptz;
BEGIN
 SELECT u.id INTO account_id FROM public.users u JOIN public.sessions s ON s.user_id=u.id
 WHERE s.token_hash=parent_hash AND u.disabled_at IS NULL FOR UPDATE OF u;
 IF account_id IS NULL THEN RETURN NULL; END IF;
 SELECT s.expires_at INTO parent_expiry FROM public.sessions s WHERE s.user_id=account_id
 AND s.token_hash=parent_hash AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF parent_expiry IS NULL THEN RETURN NULL; END IF;
 RETURN auth.create_session(account_id,new_hash,least(parent_expiry,until_time));
END;
$$;
REVOKE ALL ON FUNCTION auth.desktop_session(text,text,timestamptz) FROM PUBLIC,neural_runtime;
GRANT EXECUTE ON FUNCTION auth.desktop_session(text,text,timestamptz) TO neural_auth;
COMMIT;
