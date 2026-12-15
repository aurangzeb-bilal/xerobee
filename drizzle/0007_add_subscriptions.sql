CREATE TABLE "admin_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor" text NOT NULL,
	"org_id" uuid,
	"org_name" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"monthly_checks" integer NOT NULL,
	"max_apps" integer NOT NULL,
	"max_members" integer NOT NULL,
	"max_rules" integer NOT NULL,
	"max_limits" integer NOT NULL,
	"rate_per_minute" integer NOT NULL,
	"log_retention_days" integer NOT NULL,
	"trial_days" integer DEFAULT 14 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" text NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"trials_granted" integer DEFAULT 0 NOT NULL,
	"paid_until" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_months" (
	"org_id" uuid NOT NULL,
	"month" text NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_months_org_id_month_pk" PRIMARY KEY("org_id","month")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "platform_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_overrides" ADD CONSTRAINT "plan_overrides_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_months" ADD CONSTRAINT "usage_months_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_events_created_idx" ON "admin_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "admin_events_org_idx" ON "admin_events" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_overrides_org_key_idx" ON "plan_overrides" USING btree ("org_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "plans_name_idx" ON "plans" USING btree ("name");--> statement-breakpoint
-- Three starter plans. All of them can be edited in the back office.
INSERT INTO "plans" ("name", "monthly_checks", "max_apps", "max_members", "max_rules", "max_limits", "rate_per_minute", "log_retention_days", "trial_days") VALUES
	('Starter', 10000, 2, 3, 100, 5, 120, 30, 14),
	('Growth', 100000, 5, 10, 500, 20, 300, 90, 14),
	('Scale', 1000000, 25, 50, 2000, 50, 1000, 365, 14);--> statement-breakpoint
-- Organisations that exist before subscriptions are the platform's own: active on the largest plan, with no end date.
INSERT INTO "subscriptions" ("org_id", "plan_id", "status")
	SELECT o."id", p."id", 'active' FROM "orgs" o CROSS JOIN "plans" p WHERE p."name" = 'Scale';--> statement-breakpoint
-- Their owners run the back office.
UPDATE "users" SET "platform_admin" = true WHERE "role" = 'owner';--> statement-breakpoint
-- Start this month's usage from the checks already logged.
INSERT INTO "usage_months" ("org_id", "month", "checks")
	SELECT "org_id", to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), count(*)::int FROM "check_logs"
	WHERE "created_at" >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' GROUP BY "org_id";
