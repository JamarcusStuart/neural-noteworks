CREATE FUNCTION public.delete_unreferenced_attachment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_attachment_id uuid;
BEGIN
  -- Serialize against concurrent inserts. PostgreSQL's foreign-key check
  -- takes FOR KEY SHARE on the referenced attachment row.
  SELECT a.id
  INTO v_attachment_id
  FROM public.attachments AS a
  WHERE a.workspace_id = OLD.workspace_id
    AND a.id = OLD.attachment_id
  FOR UPDATE;

  -- The attachment may already be disappearing through a workspace or
  -- attachment cascade. Its existing DELETE trigger handles file cleanup.
  IF NOT FOUND THEN
    RETURN OLD;
  END IF;

  -- Keep this as a separate statement: at READ COMMITTED it obtains a
  -- fresh snapshot after any conflicting insert transaction has completed.
  DELETE FROM public.attachments AS a
  WHERE a.workspace_id = OLD.workspace_id
    AND a.id = OLD.attachment_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.note_attachments AS na
      WHERE na.workspace_id = OLD.workspace_id
        AND na.attachment_id = OLD.attachment_id
    );

  RETURN OLD;
END;
$function$;
--> statement-breakpoint

ALTER FUNCTION public.delete_unreferenced_attachment() OWNER TO neural_owner;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.delete_unreferenced_attachment() FROM PUBLIC;
--> statement-breakpoint

CREATE TRIGGER note_attachments_delete_unreferenced
AFTER DELETE ON public.note_attachments
FOR EACH ROW
EXECUTE FUNCTION public.delete_unreferenced_attachment();
