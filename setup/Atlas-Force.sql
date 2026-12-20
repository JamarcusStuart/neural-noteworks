BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
IF current_database()<>'neural_notes' THEN RAISE EXCEPTION 'Test database required'; END IF;
END $$;
CREATE TABLE public.atlas_note_links(
 owner_id uuid NOT NULL,a uuid NOT NULL,b uuid NOT NULL,
 wa uuid NOT NULL,wb uuid NOT NULL,CHECK(wa<>wb),
 FOREIGN KEY(wa,a) REFERENCES public.notes(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(wb,b) REFERENCES public.notes(workspace_id,id) ON DELETE CASCADE,
 PRIMARY KEY(owner_id,a,b),CHECK(a<b),
 FOREIGN KEY(owner_id,wa) REFERENCES public.workspaces(owner_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,wb) REFERENCES public.workspaces(owner_id,id) ON DELETE CASCADE
);
ALTER TABLE public.atlas_note_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atlas_note_links FORCE ROW LEVEL SECURITY;
CREATE POLICY atlas_owner ON public.atlas_note_links FOR ALL TO neural_runtime USING(owner_id=auth.current_app_user_id()) WITH CHECK(owner_id=auth.current_app_user_id());
REVOKE ALL ON public.atlas_note_links FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON public.atlas_note_links TO neural_runtime;
COMMIT;
