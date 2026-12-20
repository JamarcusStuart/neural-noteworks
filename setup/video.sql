-- Separate, opt-in test database step. Keep historical Drizzle migrations unchanged.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'neural_notes' THEN
    RAISE EXCEPTION 'Expected the neural_notes database';
  END IF;
END;
$guard$;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.attachments DROP CONSTRAINT attachments_kind_check,
  ADD CONSTRAINT attachments_kind_check CHECK
    (kind IN ('image','pdf') OR (kind = 'video' AND media_type = 'video/mp4'));
COMMIT;
