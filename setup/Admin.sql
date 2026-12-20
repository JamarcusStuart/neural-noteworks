-- Additive test-stack migration. No existing data or RLS policies are removed.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
 IF current_database() <> 'neural_notes' THEN RAISE EXCEPTION 'Expected neural_notes'; END IF;
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='neural_runtime' AND NOT rolsuper AND NOT rolbypassrls) THEN RAISE EXCEPTION 'Unsafe runtime role'; END IF;
 IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.users'::regclass AND relowner='neural_owner'::regrole AND relrowsecurity AND NOT relforcerowsecurity) THEN RAISE EXCEPTION 'Unexpected users ownership or RLS'; END IF;
 IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.sessions'::regclass AND relowner='neural_owner'::regrole AND relrowsecurity AND NOT relforcerowsecurity) THEN RAISE EXCEPTION 'Unexpected sessions ownership or RLS'; END IF;
END
$guard$;
SET LOCAL ROLE neural_owner;
CREATE TABLE IF NOT EXISTS auth_private.admin_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 target_id uuid NOT NULL,
 action text NOT NULL CHECK (action IN ('create','promote','demote','disable','enable','reset','revoke','bootstrap')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS auth_private.admin_backup_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 bytes bigint NOT NULL CHECK (bytes > 0)
);
REVOKE ALL ON auth_private.admin_events, auth_private.admin_backup_log FROM PUBLIC, neural_runtime, neural_auth;

CREATE OR REPLACE FUNCTION auth.admin_access()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (SELECT 1 FROM public.users u
 WHERE u.id=auth.current_app_user_id() AND u.role='admin' AND u.disabled_at IS NULL);
$$;
CREATE OR REPLACE FUNCTION auth_private.require_admin()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor := auth.current_app_user_id();
 IF actor IS NULL OR NOT auth.admin_access() THEN
  RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501';
 END IF;
 RETURN actor;
END;
$$;

CREATE OR REPLACE FUNCTION auth.admin_accounts(p_search text,p_offset integer)
RETURNS TABLE(id uuid,email text,role text,disabled boolean,created_at timestamptz,last_seen timestamptz,is_self boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor := auth_private.require_admin();
 IF p_search IS NULL OR length(p_search)>254 OR p_offset IS NULL OR p_offset<0 THEN
  RAISE EXCEPTION 'Invalid search' USING ERRCODE='22023';
 END IF;
 RETURN QUERY SELECT u.id,u.email::text,u.role::text,u.disabled_at IS NOT NULL,u.created_at,
 (SELECT max(s.last_seen_at) FROM public.sessions s WHERE s.user_id=u.id),
 u.id=actor
 FROM public.users u WHERE strpos(lower(u.email),lower(p_search))>0 OR p_search=''
 ORDER BY lower(u.email),u.id LIMIT 101 OFFSET p_offset;
END;
$$;

CREATE OR REPLACE FUNCTION auth.admin_overview()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM auth_private.require_admin();
 RETURN jsonb_build_object(
 'accounts',(SELECT count(*) FROM public.users),
 'activeAccounts',(SELECT count(*) FROM public.users WHERE disabled_at IS NULL),
 'admins',(SELECT count(*) FROM public.users WHERE role='admin' AND disabled_at IS NULL),
 'sessions',(SELECT count(*) FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE s.expires_at>clock_timestamp() AND u.disabled_at IS NULL),
 'databaseBytes',pg_database_size(current_database()),
 'backup',(SELECT jsonb_build_object('verifiedAt',verified_at,'bytes',bytes) FROM auth_private.admin_backup_log ORDER BY id DESC LIMIT 1));
END;
$$;

CREATE OR REPLACE FUNCTION auth.admin_audit()
RETURNS TABLE(id text,action text,actor text,target text,occurred_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM auth_private.require_admin();
 RETURN QUERY SELECT e.id::text,e.action,coalesce(a.email::text,'Removed account'),coalesce(t.email::text,'Removed account'),e.occurred_at
 FROM auth_private.admin_events e LEFT JOIN public.users a ON a.id=e.actor_id LEFT JOIN public.users t ON t.id=e.target_id
 ORDER BY e.id DESC LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION auth.admin_mutate(p_action text,p_target uuid,p_email text,p_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; target_id uuid; target_role text; target_disabled boolean;
BEGIN
 -- Serialize role changes, then recheck the signed session and current role.
 PERFORM pg_advisory_xact_lock(hashtextextended('neural-admin-management-v1',0));
 actor := auth_private.require_admin();
 IF p_action IS NULL OR p_action NOT IN ('create','promote','demote','disable','enable','reset','revoke') THEN
  RAISE EXCEPTION 'Invalid action' USING ERRCODE='22023';
 END IF;
 IF p_action IN ('create','reset') AND (p_hash IS NULL OR p_hash !~ '^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$') THEN
  RAISE EXCEPTION 'Invalid password hash' USING ERRCODE='22023';
 END IF;
 IF p_action='create' THEN
  IF p_email IS NULL OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
   RAISE EXCEPTION 'Invalid email' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.users(email,password_hash,role) VALUES(lower(btrim(p_email)),p_hash,'user') RETURNING id INTO target_id;
 ELSE
  IF p_target=actor THEN RAISE EXCEPTION 'Cannot manage your own account here' USING ERRCODE='22023'; END IF;
  SELECT u.id,u.role,u.disabled_at IS NOT NULL INTO target_id,target_role,target_disabled
   FROM public.users u WHERE u.id=p_target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found' USING ERRCODE='P0002'; END IF;
  IF p_action='promote' AND target_disabled THEN RAISE EXCEPTION 'Enable the account before promoting' USING ERRCODE='22023'; END IF;
  IF p_action='promote' THEN UPDATE public.users SET role='admin',updated_at=clock_timestamp() WHERE id=target_id;
  ELSIF p_action='demote' THEN UPDATE public.users SET role='user',updated_at=clock_timestamp() WHERE id=target_id;
  ELSIF p_action='disable' THEN UPDATE public.users SET disabled_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=target_id;
  ELSIF p_action='enable' THEN UPDATE public.users SET disabled_at=NULL,updated_at=clock_timestamp() WHERE id=target_id;
  ELSIF p_action='reset' THEN UPDATE public.users SET password_hash=p_hash,updated_at=clock_timestamp() WHERE id=target_id;
  END IF;
  IF p_action IN ('demote','disable','reset','revoke') THEN DELETE FROM public.sessions WHERE user_id=target_id; END IF;
 END IF;
 INSERT INTO auth_private.admin_events(actor_id,target_id,action) VALUES(actor,target_id,p_action);
 RETURN target_id;
END;
$$;

-- Prevent an old password verified just before reset from creating a fresh session.
CREATE OR REPLACE FUNCTION auth.create_verified_session(p_user uuid,p_hash text,p_token text,p_expires timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM 1 FROM public.users u WHERE u.id=p_user AND u.password_hash=p_hash AND u.disabled_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN auth.create_session(p_user,p_token,p_expires);
END;
$$;
-- Only database operators can bootstrap an admin; never expose this as HTTP.
CREATE OR REPLACE FUNCTION auth_private.bootstrap_admin(p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('neural-admin-management-v1',0));
 IF EXISTS (SELECT FROM public.users WHERE role='admin' AND disabled_at IS NULL) THEN
  RAISE EXCEPTION 'An active administrator already exists' USING ERRCODE='22023';
 END IF;
 SELECT id INTO target FROM public.users WHERE lower(email)=lower(btrim(p_email)) AND disabled_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active account not found' USING ERRCODE='P0002'; END IF;
 UPDATE public.users SET role='admin',updated_at=clock_timestamp() WHERE id=target;
 INSERT INTO auth_private.admin_events(actor_id,target_id,action) VALUES(target,target,'bootstrap');
 RETURN target;
END;
$$;
REVOKE ALL ON FUNCTION auth_private.bootstrap_admin(text) FROM PUBLIC,neural_runtime,neural_auth;
REVOKE ALL ON FUNCTION auth_private.require_admin() FROM PUBLIC,neural_runtime,neural_auth;
REVOKE ALL ON FUNCTION auth.admin_access(),auth.admin_accounts(text,integer),auth.admin_overview(),auth.admin_audit(),auth.admin_mutate(text,uuid,text,text) FROM PUBLIC,neural_auth;
GRANT EXECUTE ON FUNCTION auth.admin_access(),auth.admin_accounts(text,integer),auth.admin_overview(),auth.admin_audit(),auth.admin_mutate(text,uuid,text,text) TO neural_runtime;
REVOKE ALL ON FUNCTION auth.create_verified_session(uuid,text,text,timestamptz) FROM PUBLIC,neural_runtime;
GRANT EXECUTE ON FUNCTION auth.create_verified_session(uuid,text,text,timestamptz) TO neural_auth;
COMMIT;
