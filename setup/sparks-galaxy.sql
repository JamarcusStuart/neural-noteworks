BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF current_database()<>'neural_notes' OR
    NOT EXISTS(SELECT FROM pg_class WHERE oid='public.study_sparks'::regclass AND relrowsecurity AND relforcerowsecurity)
 THEN RAISE EXCEPTION 'Expected isolated legacy Study Sparks table'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.study_sparks_accounts (
 owner_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
 state jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.study_sparks_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_sparks_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sparks_account_owner ON public.study_sparks_accounts;
CREATE POLICY sparks_account_owner ON public.study_sparks_accounts FOR ALL TO neural_runtime
 USING (owner_id=auth.current_app_user_id())
 WITH CHECK (owner_id=auth.current_app_user_id());
REVOKE ALL ON public.study_sparks_accounts FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.study_sparks_accounts TO neural_runtime;
COMMIT;
