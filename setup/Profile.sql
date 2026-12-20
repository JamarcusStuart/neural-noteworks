BEGIN;
DO $$ BEGIN IF current_database()<>'neural_notes' THEN RAISE EXCEPTION 'Test database only'; END IF; END $$;
SET LOCAL lock_timeout='3s';
CREATE TABLE public.account_photos(
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
 photo bytea NOT NULL CHECK(octet_length(photo) BETWEEN 12 AND 524288)
);
ALTER TABLE public.account_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY own_photo ON public.account_photos FOR ALL TO neural_runtime
 USING(user_id=auth.current_app_user_id()) WITH CHECK(user_id=auth.current_app_user_id());
REVOKE ALL ON public.account_photos FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.account_photos TO neural_runtime;
COMMIT;
