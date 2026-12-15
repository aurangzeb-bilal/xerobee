CREATE TABLE "velocity_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"limit_id" uuid NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "velocity_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"value" text DEFAULT '' NOT NULL,
	"max_count" integer NOT NULL,
	"window_seconds" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"preview" boolean DEFAULT false NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "velocity_events" ADD CONSTRAINT "velocity_events_limit_id_velocity_limits_id_fk" FOREIGN KEY ("limit_id") REFERENCES "public"."velocity_limits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "velocity_limits" ADD CONSTRAINT "velocity_limits_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "velocity_limits" ADD CONSTRAINT "velocity_limits_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "velocity_events_lookup_idx" ON "velocity_events" USING btree ("limit_id","key_hash","created_at");--> statement-breakpoint
CREATE INDEX "velocity_events_created_idx" ON "velocity_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "velocity_limits_app_idx" ON "velocity_limits" USING btree ("app_id");