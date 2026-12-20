BEGIN;
SET LOCAL lock_timeout='4s';
DO $$
BEGIN
 IF current_database()<>'neural_notes' OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.user_preferences'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Expected test preferences with forced RLS'; END IF;
END $$;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS ui_options jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $$
BEGIN
 IF NOT has_column_privilege('neural_runtime','public.user_preferences','ui_options','SELECT') OR NOT has_column_privilege('neural_runtime','public.user_preferences','ui_options','UPDATE') OR NOT has_column_privilege('neural_runtime','public.user_preferences','ui_options','INSERT') THEN RAISE EXCEPTION 'Missing preferences permissions'; END IF;
END $$;
SET LOCAL lock_timeout='4s';
DO $$
BEGIN
 IF current_database()<>'neural_notes' OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.calendar_events'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Expected test schedule with forced RLS'; END IF;
END $$;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS schedule_key text,
 ADD COLUMN IF NOT EXISTS version uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '#4285f4';
CREATE UNIQUE INDEX IF NOT EXISTS calendar_schedule_key ON public.calendar_events(workspace_id,schedule_key);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.calendar_events TO neural_runtime;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF current_database()<>'neural_notes' OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.users'::regclass AND relowner='neural_owner'::regrole AND relrowsecurity) THEN RAISE EXCEPTION 'Unexpected database or owner'; END IF;
END $$;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS display_name varchar(80);
CREATE TABLE IF NOT EXISTS public.graph_layouts (
 owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 scope text NOT NULL,
 workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
 revision uuid DEFAULT gen_random_uuid() NOT NULL,
 points jsonb NOT NULL CHECK(jsonb_typeof(points)='array' AND jsonb_array_length(points)<=5000),
 PRIMARY KEY(owner_id,scope),
 CHECK((scope='atlas' AND workspace_id IS NULL) OR (workspace_id IS NOT NULL AND scope=workspace_id::text))
);
ALTER TABLE public.graph_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.graph_layouts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS graph_layout_owner ON public.graph_layouts;
CREATE POLICY graph_layout_owner ON public.graph_layouts TO neural_runtime USING (
 owner_id=auth.current_app_user_id() AND (workspace_id IS NULL OR EXISTS(SELECT FROM public.workspaces w WHERE w.id=graph_layouts.workspace_id AND w.owner_id=auth.current_app_user_id()))
);
REVOKE ALL ON public.graph_layouts FROM PUBLIC,neural_auth;
GRANT SELECT,INSERT,UPDATE ON public.graph_layouts TO neural_runtime;
SET LOCAL ROLE neural_owner;
CREATE OR REPLACE FUNCTION auth.my_details() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('email',email,'name',coalesce(display_name,''),'sessions',
 (SELECT count(*) FROM public.sessions s WHERE s.user_id=u.id AND s.expires_at>clock_timestamp()))
 FROM public.users u WHERE id=auth.current_app_user_id() AND disabled_at IS NULL
$$;
CREATE OR REPLACE FUNCTION auth.my_action(op text,val text,expected text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.current_app_user_id();
BEGIN
 IF actor IS NULL THEN RETURN false; END IF;
 IF op='name' AND val IS NOT NULL AND length(val)<=80 THEN
 UPDATE public.users SET display_name=btrim(val),updated_at=now() WHERE id=actor;
 RETURN FOUND;
 END IF;
 IF op='password' AND val ~ '^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$' THEN
 UPDATE public.users SET password_hash=val,updated_at=now() WHERE id=actor AND password_hash=expected AND disabled_at IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 ELSIF op='email' AND val IS NOT NULL AND length(val)<=254 AND val ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
 UPDATE public.users SET email=lower(val),updated_at=now() WHERE id=actor AND password_hash=expected AND disabled_at IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 ELSIF op IS DISTINCT FROM 'logoutOthers' THEN RETURN false;
 END IF;
 DELETE FROM public.sessions WHERE user_id=actor AND id<>current_setting('app.session_id')::uuid;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION auth.my_details(),auth.my_action(text,text,text) FROM PUBLIC,neural_auth;
GRANT EXECUTE ON FUNCTION auth.my_details(),auth.my_action(text,text,text) TO neural_runtime;
COMMIT;
