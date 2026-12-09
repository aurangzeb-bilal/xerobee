-- Hand-ordered so existing data survives: every organisation gets one app,
-- "Default app", which inherits its current settings, rules, keys, and logs.
CREATE TABLE "apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"block_disposable" boolean DEFAULT true NOT NULL,
	"check_mx" boolean DEFAULT true NOT NULL,
	"preview_disposable" boolean DEFAULT false NOT NULL,
	"preview_mx" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apps_org_name_idx" ON "apps" USING btree ("org_id","name");--> statement-breakpoint
INSERT INTO "apps" ("org_id", "name", "block_disposable", "check_mx", "preview_disposable", "preview_mx", "created_at")
	SELECT "id", 'Default app', "block_disposable", "check_mx", "preview_disposable", "preview_mx", "created_at" FROM "orgs";--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "check_logs" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "rules" ADD COLUMN "app_id" uuid;--> statement-breakpoint
UPDATE "api_keys" SET "app_id" = "apps"."id" FROM "apps" WHERE "apps"."org_id" = "api_keys"."org_id";--> statement-breakpoint
UPDATE "rules" SET "app_id" = "apps"."id" FROM "apps" WHERE "apps"."org_id" = "rules"."org_id";--> statement-breakpoint
UPDATE "check_logs" SET "app_id" = "apps"."id" FROM "apps" WHERE "apps"."org_id" = "check_logs"."org_id";--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "app_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "rules" ALTER COLUMN "app_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rules" ADD CONSTRAINT "rules_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "check_logs_app_created_idx" ON "check_logs" USING btree ("app_id","created_at");--> statement-breakpoint
CREATE INDEX "rules_app_idx" ON "rules" USING btree ("app_id");--> statement-breakpoint
ALTER TABLE "orgs" DROP COLUMN "block_disposable";--> statement-breakpoint
ALTER TABLE "orgs" DROP COLUMN "check_mx";--> statement-breakpoint
ALTER TABLE "orgs" DROP COLUMN "preview_disposable";--> statement-breakpoint
ALTER TABLE "orgs" DROP COLUMN "preview_mx";
