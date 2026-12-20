BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL row_security=off;
DO $$BEGIN
 IF current_database()<>'neural_notes' OR to_regprocedure('auth_private.require_admin()') IS NULL
 THEN RAISE EXCEPTION 'Expected admin-enabled test database'; END IF;
END$$;
LOCK TABLE public.attachments IN SHARE ROW EXCLUSIVE MODE;
SET LOCAL ROLE neural_owner;
CREATE TABLE auth_private.storage_accounts (
 account uuid PRIMARY KEY, used_bytes bigint NOT NULL DEFAULT 0 CHECK(used_bytes>=0),
 cap_mib integer CHECK(cap_mib BETWEEN 0 AND 1048576)
);
CREATE TABLE auth_private.storage_items (item uuid PRIMARY KEY, account uuid NOT NULL);
CREATE TABLE auth_private.storage_changes (
 actor uuid NOT NULL, account uuid NOT NULL, cap_mib integer, changed_at timestamptz DEFAULT now()
);
REVOKE ALL ON auth_private.storage_accounts,auth_private.storage_items,auth_private.storage_changes FROM PUBLIC, neural_runtime, neural_auth, neural_cleanup;
RESET ROLE;
INSERT INTO auth_private.storage_items
 SELECT a.id,w.owner_id FROM public.attachments a JOIN public.workspaces w ON w.id=a.workspace_id;
INSERT INTO auth_private.storage_accounts(account,used_bytes)
 SELECT i.account,sum(a.size_bytes) FROM public.attachments a JOIN auth_private.storage_items i ON i.item=a.id GROUP BY i.account;
SET LOCAL ROLE neural_owner;
CREATE FUNCTION auth_private.track_storage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid; total bigint; cap integer;
BEGIN
 IF TG_OP='INSERT' THEN
  uid:=auth.current_app_user_id();
  IF uid IS NULL THEN RAISE EXCEPTION 'Account required' USING ERRCODE='42501'; END IF;
  INSERT INTO auth_private.storage_accounts AS s(account,used_bytes) VALUES(uid,NEW.size_bytes)
   ON CONFLICT(account) DO UPDATE SET used_bytes=s.used_bytes+EXCLUDED.used_bytes
   RETURNING used_bytes,cap_mib INTO total,cap;
  IF total>cap::bigint*1048576 THEN RAISE EXCEPTION 'Attachment quota exceeded' USING ERRCODE='P7501'; END IF;
  INSERT INTO auth_private.storage_items VALUES(NEW.id,uid);
 ELSIF TG_OP='DELETE' THEN
  DELETE FROM auth_private.storage_items WHERE item=OLD.id RETURNING account INTO STRICT uid;
  UPDATE auth_private.storage_accounts SET used_bytes=used_bytes-OLD.size_bytes WHERE account=uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing storage account'; END IF;
 ELSIF (NEW.workspace_id,NEW.id,NEW.size_bytes) IS DISTINCT FROM (OLD.workspace_id,OLD.id,OLD.size_bytes) THEN
  RAISE EXCEPTION 'Attachment identity and size are immutable';
 END IF;
 RETURN NULL;
END$$;
REVOKE ALL ON FUNCTION auth_private.track_storage() FROM PUBLIC;
CREATE TRIGGER storage_accounting AFTER INSERT OR DELETE OR UPDATE ON public.attachments
 FOR EACH ROW EXECUTE FUNCTION auth_private.track_storage();
CREATE FUNCTION auth.storage_report() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM auth_private.require_admin();
 RETURN jsonb_build_object('accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object(
 'id',u.id,'email',u.email,'used',coalesce(s.used_bytes,0),'limit',s.cap_mib) ORDER BY u.email),'[]'::jsonb)
 FROM public.users u LEFT JOIN auth_private.storage_accounts s ON s.account=u.id),
 'pending',(SELECT count(*) FROM public.attachment_cleanup_jobs WHERE status IN ('pending','processing')),
 'failed',(SELECT count(*) FROM public.attachment_cleanup_jobs WHERE status='failed'));
END$$;
CREATE FUNCTION auth.set_storage_cap(target uuid,cap integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid;
BEGIN
 actor_id:=auth_private.require_admin();
 IF NOT EXISTS(SELECT FROM public.users WHERE id=target) THEN RAISE EXCEPTION 'Unknown account' USING ERRCODE='P0002'; END IF;
 INSERT INTO auth_private.storage_accounts(account,cap_mib) VALUES(target,cap)
 ON CONFLICT(account) DO UPDATE SET cap_mib=EXCLUDED.cap_mib;
 INSERT INTO auth_private.storage_changes(actor,account,cap_mib) VALUES(actor_id,target,cap);
END$$;
REVOKE ALL ON FUNCTION auth.storage_report(),auth.set_storage_cap(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.storage_report(),auth.set_storage_cap(uuid,integer) TO neural_runtime;
COMMIT;
