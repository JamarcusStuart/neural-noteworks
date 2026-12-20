BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
IF current_database()<>'neural_notes' OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.workspaces'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Expected test database with workspace isolation'; END IF;
END $$;
CREATE TABLE public.organizers(workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE, revision integer NOT NULL DEFAULT 1,data jsonb NOT NULL);
ALTER TABLE public.organizers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizers FORCE ROW LEVEL SECURITY;
CREATE POLICY own ON public.organizers FOR ALL TO neural_runtime USING (EXISTS(SELECT FROM public.workspaces w WHERE w.id=organizers.workspace_id));
REVOKE ALL ON public.organizers FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.organizers TO neural_runtime;
COMMIT;
