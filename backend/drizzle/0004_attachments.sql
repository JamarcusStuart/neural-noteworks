CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"storage_key" varchar(64) NOT NULL,
	"original_name" varchar(255) NOT NULL,
	"kind" varchar(16) NOT NULL,
	"media_type" varchar(100) NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"status" varchar(16) DEFAULT 'ready' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "attachments_kind_check" CHECK ("attachments"."kind" in ('image', 'pdf')),
	CONSTRAINT "attachments_status_check" CHECK ("attachments"."status" in ('ready', 'quarantined', 'rejected')),
	CONSTRAINT "attachments_size_check" CHECK ("attachments"."size_bytes" > 0 and "attachments"."size_bytes" <= 26214400),
	CONSTRAINT "attachments_storage_key_check" CHECK ("attachments"."storage_key" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "attachments_sha256_check" CHECK ("attachments"."sha256" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "attachments_original_name_check" CHECK (length(trim("attachments"."original_name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "note_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"note_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_attachments_workspace_note_attachment_unique" UNIQUE("workspace_id","note_id","attachment_id")
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_attachments" ADD CONSTRAINT "note_attachments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_attachments" ADD CONSTRAINT "note_attachments_note_same_workspace_fk" FOREIGN KEY ("workspace_id","note_id") REFERENCES "public"."notes"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_attachments" ADD CONSTRAINT "note_attachments_attachment_same_workspace_fk" FOREIGN KEY ("workspace_id","attachment_id") REFERENCES "public"."attachments"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_storage_key_idx" ON "attachments" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "attachments_workspace_id_idx" ON "attachments" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "note_attachments_workspace_note_idx" ON "note_attachments" USING btree ("workspace_id","note_id");--> statement-breakpoint
CREATE INDEX "note_attachments_workspace_attachment_idx" ON "note_attachments" USING btree ("workspace_id","attachment_id");

--> statement-breakpoint
REVOKE ALL ON TABLE public.attachments, public.note_attachments FROM PUBLIC, neural_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.attachments TO neural_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.note_attachments TO neural_runtime;
--> statement-breakpoint
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.attachments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY attachments_user_isolation
ON public.attachments
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
--> statement-breakpoint
ALTER TABLE public.note_attachments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.note_attachments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY note_attachments_user_isolation
ON public.note_attachments
FOR ALL TO neural_runtime
USING (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.workspaces AS w
    WHERE w.id = workspace_id
      AND w.owner_id = auth.current_app_user_id()
  )
);
