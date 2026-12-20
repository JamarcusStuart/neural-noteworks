CREATE TABLE public.attachment_cleanup_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key varchar(64) NOT NULL UNIQUE,
  status varchar(16) NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT attachment_cleanup_jobs_status_check
    CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  CONSTRAINT attachment_cleanup_jobs_key_check
    CHECK (storage_key ~ '^[a-f0-9]{64}$'),
  CONSTRAINT attachment_cleanup_jobs_attempts_check
    CHECK (attempts >= 0 AND attempts <= 12),
  CONSTRAINT attachment_cleanup_jobs_lease_check
    CHECK (
      (status = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
      OR
      (status <> 'processing' AND lease_token IS NULL AND lease_expires_at IS NULL)
    )
);
--> statement-breakpoint
ALTER TABLE public.attachment_cleanup_jobs OWNER TO neural_owner;
--> statement-breakpoint
CREATE INDEX attachment_cleanup_jobs_claim_idx
  ON public.attachment_cleanup_jobs (status, available_at, created_at);
--> statement-breakpoint
CREATE INDEX attachment_cleanup_jobs_lease_idx
  ON public.attachment_cleanup_jobs (lease_expires_at)
  WHERE status = 'processing';
--> statement-breakpoint
REVOKE ALL ON TABLE public.attachment_cleanup_jobs
  FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
--> statement-breakpoint

CREATE FUNCTION public.enqueue_attachment_cleanup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
  INSERT INTO public.attachment_cleanup_jobs (storage_key)
  VALUES (OLD.storage_key)
  ON CONFLICT (storage_key) DO NOTHING;

  RETURN OLD;
END;
$function$;
--> statement-breakpoint
ALTER FUNCTION public.enqueue_attachment_cleanup() OWNER TO neural_owner;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enqueue_attachment_cleanup()
  FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
--> statement-breakpoint
CREATE TRIGGER attachments_enqueue_cleanup
BEFORE DELETE ON public.attachments
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_attachment_cleanup();
--> statement-breakpoint

CREATE FUNCTION public.claim_attachment_cleanup_jobs(p_limit integer DEFAULT 5)
RETURNS TABLE (
  id uuid,
  storage_key varchar(64),
  lease_token uuid,
  attempts integer,
  lease_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
  UPDATE public.attachment_cleanup_jobs AS j
  SET
    status = 'failed',
    lease_token = NULL,
    lease_expires_at = NULL,
    last_error_code = COALESCE(j.last_error_code, 'lease_exhausted'),
    updated_at = clock_timestamp()
  WHERE j.status = 'processing'
    AND j.attempts >= 12
    AND j.lease_expires_at <= clock_timestamp();

  RETURN QUERY
  WITH candidates AS (
    SELECT j.id
    FROM public.attachment_cleanup_jobs AS j
    WHERE
      (j.status = 'pending' AND j.available_at <= clock_timestamp())
      OR
      (j.status = 'processing' AND j.attempts < 12 AND j.lease_expires_at <= clock_timestamp())
    ORDER BY j.available_at, j.created_at
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 1), 1), 10)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.attachment_cleanup_jobs AS j
  SET
    status = 'processing',
    attempts = j.attempts + 1,
    lease_token = gen_random_uuid(),
    lease_expires_at = clock_timestamp() + interval '5 minutes',
    updated_at = clock_timestamp()
  FROM candidates AS c
  WHERE j.id = c.id
    AND j.attempts < 12
  RETURNING j.id, j.storage_key, j.lease_token, j.attempts, j.lease_expires_at;
END;
$function$;
--> statement-breakpoint
ALTER FUNCTION public.claim_attachment_cleanup_jobs(integer) OWNER TO neural_owner;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_attachment_cleanup_jobs(integer)
  FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_attachment_cleanup_jobs(integer)
  TO neural_cleanup;
--> statement-breakpoint

CREATE FUNCTION public.complete_attachment_cleanup_job(p_id uuid, p_lease_token uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  changed integer;
BEGIN
  IF p_id IS NULL OR p_lease_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.attachment_cleanup_jobs
  SET
    status = 'completed',
    lease_token = NULL,
    lease_expires_at = NULL,
    last_error_code = NULL,
    updated_at = clock_timestamp()
  WHERE id = p_id
    AND status = 'processing'
    AND lease_token = p_lease_token
    AND lease_expires_at > clock_timestamp();

  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END;
$function$;
--> statement-breakpoint
ALTER FUNCTION public.complete_attachment_cleanup_job(uuid, uuid) OWNER TO neural_owner;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.complete_attachment_cleanup_job(uuid, uuid)
  FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.complete_attachment_cleanup_job(uuid, uuid)
  TO neural_cleanup;
--> statement-breakpoint

CREATE FUNCTION public.retry_attachment_cleanup_job(
  p_id uuid,
  p_lease_token uuid,
  p_error_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  changed integer;
BEGIN
  IF p_id IS NULL OR p_lease_token IS NULL
     OR p_error_code IS NULL
     OR p_error_code !~ '^[a-z0-9_-]{1,64}$' THEN
    RETURN false;
  END IF;

  UPDATE public.attachment_cleanup_jobs
  SET
    status = CASE WHEN attempts >= 12 THEN 'failed' ELSE 'pending' END,
    available_at = CASE
      WHEN attempts >= 12 THEN available_at
      ELSE clock_timestamp() + make_interval(
        secs => LEAST(3600, (5 * power(2, LEAST(attempts - 1, 10)))::integer)
      )
    END,
    lease_token = NULL,
    lease_expires_at = NULL,
    last_error_code = p_error_code,
    updated_at = clock_timestamp()
  WHERE id = p_id
    AND status = 'processing'
    AND lease_token = p_lease_token
    AND lease_expires_at > clock_timestamp();

  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END;
$function$;
--> statement-breakpoint
ALTER FUNCTION public.retry_attachment_cleanup_job(uuid, uuid, text) OWNER TO neural_owner;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.retry_attachment_cleanup_job(uuid, uuid, text)
  FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.retry_attachment_cleanup_job(uuid, uuid, text)
  TO neural_cleanup;
