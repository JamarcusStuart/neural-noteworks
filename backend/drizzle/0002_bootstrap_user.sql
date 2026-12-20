CREATE FUNCTION auth.bootstrap_user(
  p_email text,
  p_password_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  normalized_email text;
  new_user_id uuid;
BEGIN
  normalized_email := pg_catalog.lower(pg_catalog.btrim(p_email));

  IF normalized_email IS NULL
     OR pg_catalog.length(normalized_email) > 254
     OR normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  THEN
    RAISE EXCEPTION 'Invalid email address';
  END IF;

  IF p_password_hash IS NULL
     OR p_password_hash !~ '^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
  THEN
    RAISE EXCEPTION 'Invalid password hash';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('neural-noteworking-first-user-bootstrap', 0)
  );

  IF EXISTS (SELECT 1 FROM public.users LIMIT 1) THEN
    RAISE EXCEPTION 'Initial account has already been created';
  END IF;

  INSERT INTO public.users (email, password_hash, role)
  VALUES (normalized_email, p_password_hash, 'user')
  RETURNING id INTO new_user_id;

  RETURN new_user_id;
END;
$function$;
--> statement-breakpoint

ALTER FUNCTION auth.bootstrap_user(text, text) OWNER TO neural_owner;
--> statement-breakpoint

REVOKE ALL ON FUNCTION auth.bootstrap_user(text, text) FROM PUBLIC;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION auth.bootstrap_user(text, text) TO neural_auth;
