import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Every table carries org_id so more organisations can be added later
// without a schema change.

export const orgs = pgTable("orgs", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// An organisation has one or more apps. Each app has its own rules, built-in
// check settings, logs, and stats, and every API key belongs to one app, so a
// key can be replaced without touching the app's rules.
export const apps = pgTable(
  "apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    blockDisposable: boolean("block_disposable").notNull().default(true),
    checkMx: boolean("check_mx").notNull().default(true),
    // When a built-in check is in preview it reports what it would block without blocking.
    previewDisposable: boolean("preview_disposable").notNull().default(false),
    previewMx: boolean("preview_mx").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("apps_org_name_idx").on(t.orgId, t.name)],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    // "owner" | "admin" | "editor" | "reader". See src/lib/roles.ts for what each may do.
    role: text("role").notNull(),
    // SHA-256 of a one-time link that lets the user choose a new password.
    resetTokenHash: text("reset_token_hash"),
    resetExpiresAt: timestamp("reset_expires_at", { withTimezone: true }),
    // Two-step sign-in. The authenticator secret is encrypted; it is stored from
    // the moment setup starts and only counts once totpEnabledAt is set.
    totpSecretEnc: text("totp_secret_enc"),
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    // The time step of the last accepted code, so a code cannot be used twice.
    totpLastStep: integer("totp_last_step"),
    // JSON array of SHA-256 hashes of the unused recovery codes.
    recoveryCodeHashes: text("recovery_code_hashes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

// A person who has been invited but has not chosen a password yet. The invite
// link is shown once to whoever created it; only its hash is stored.
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedBy: text("invited_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex("invites_email_idx").on(t.email), uniqueIndex("invites_token_idx").on(t.tokenHash)],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Mode: "live" keys are logged and counted, "test" keys are not.
    env: text("env").notNull(),
    // Public identifier sent with every request.
    keyId: text("key_id").notNull(),
    // The signing secret, encrypted at rest. It has to be recoverable to verify signatures.
    secretEnc: text("secret_enc").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("api_keys_key_id_idx").on(t.keyId), index("api_keys_org_idx").on(t.orgId)],
);

export const rules = pgTable(
  "rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(), // "email" | "phone"
    // email: "domain" | "exact" | "pattern" — phone: "prefix" | "exact" | "country" | "line_type"
    matchType: text("match_type").notNull(),
    value: text("value").notNull(),
    action: text("action").notNull(), // "allow" | "block"
    note: text("note").notNull().default(""),
    enabled: boolean("enabled").notNull().default(true),
    // A block rule in preview is reported and counted but does not block.
    preview: boolean("preview").notNull().default(false),
    hits: integer("hits").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rules_org_idx").on(t.orgId), index("rules_app_idx").on(t.appId)],
);

// A velocity limit: at most maxCount checks that share the same number, prefix,
// country, address, or domain within windowSeconds. See src/engine/velocity.ts.
export const velocityLimits = pgTable(
  "velocity_limits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
    // "phone_number" | "phone_prefix" | "phone_country" | "email_address" | "email_domain"
    scope: text("scope").notNull(),
    // The prefix, country, or domain the limit is for. Empty means each one is counted separately.
    value: text("value").notNull().default(""),
    maxCount: integer("max_count").notNull(),
    windowSeconds: integer("window_seconds").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    // A limit in preview is reported and counted but does not block.
    preview: boolean("preview").notNull().default(false),
    // How many checks went over the limit.
    hits: integer("hits").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("velocity_limits_app_idx").on(t.appId)],
);

// One row per check counted towards a limit. Rows are deleted once they are
// older than the longest window. The key is a keyed hash, never the raw value.
export const velocityEvents = pgTable(
  "velocity_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    limitId: uuid("limit_id").notNull().references(() => velocityLimits.id, { onDelete: "cascade" }),
    keyHash: text("key_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("velocity_events_lookup_idx").on(t.limitId, t.keyHash, t.createdAt),
    index("velocity_events_created_idx").on(t.createdAt),
  ],
);

export const checkLogs = pgTable(
  "check_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    appId: uuid("app_id"),
    apiKeyId: uuid("api_key_id"),
    context: text("context").notNull().default(""),
    decision: text("decision").notNull(),
    // Only masked values are stored, never the raw email or phone.
    emailMasked: text("email_masked"),
    emailReason: text("email_reason"),
    phoneMasked: text("phone_masked"),
    phoneReason: text("phone_reason"),
    // The caller's address as reported by the flow, masked to its network part.
    ipMasked: text("ip_masked"),
    ipReason: text("ip_reason"),
    // True when the check was allowed but a rule or built-in check in preview would have blocked it.
    wouldBlock: boolean("would_block").notNull().default(false),
    latencyMs: integer("latency_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("check_logs_org_created_idx").on(t.orgId, t.createdAt),
    index("check_logs_app_created_idx").on(t.appId, t.createdAt),
  ],
);

export type Org = typeof orgs.$inferSelect;
export type User = typeof users.$inferSelect;
export type Invite = typeof invites.$inferSelect;
export type App = typeof apps.$inferSelect;
export type Rule = typeof rules.$inferSelect;
export type ApiKey = typeof apiKeys.$inferSelect;
export type VelocityLimit = typeof velocityLimits.$inferSelect;
export type CheckLog = typeof checkLogs.$inferSelect;
