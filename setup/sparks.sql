BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='public.workspaces'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Expected isolated workspaces'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.study_sparks (
 workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
 state jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.study_sparks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_sparks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sparks_owner ON public.study_sparks;
CREATE POLICY sparks_owner ON public.study_sparks FOR ALL TO neural_runtime
 USING (EXISTS (SELECT FROM public.workspaces w WHERE w.id=study_sparks.workspace_id));
REVOKE ALL ON public.study_sparks FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.study_sparks TO neural_runtime;
COMMIT;
