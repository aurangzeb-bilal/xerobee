# Xerobee

One place to decide which emails and phone numbers may sign up. Signup flows call a single API; the rules live in a dashboard instead of in each flow's code.

## What it does

- **Email:** checks syntax, blocks disposable domains, checks the domain can receive mail, then applies your rules (domain, exact address, or wildcard pattern).
- **Phone:** validates the number, works out its country and line type, then applies your rules (prefix, exact number, country, or line type).
- **Preview mode:** a block rule, or either built-in email check, can run in preview. It reports and counts what it would block without blocking, so you can see the impact before enforcing it.
- **Apps:** rules, settings, keys, and logs are kept separately for each of your apps, so development and production can differ.
- **Rules:** each rule allows or blocks. The most specific matching rule wins (exact beats pattern or prefix, which beat domain, line type, and country). When two are equally specific, allow beats block.

## Run it locally

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000 and create the first admin account. With no `DATABASE_URL` set, data is stored in an embedded Postgres under `.data/`, so there is nothing else to install.

```bash
npm test
```

## The API

```
POST /v1/check
Content-Type: application/json
X-Xerobee-Key: xb_live_...
X-Xerobee-Timestamp: 1796813800
X-Xerobee-Signature: 9f2c...

{ "email": "ivan@mail.ru", "phone": "+447400123456", "ip": "203.0.113.7", "context": "registration" }
```

Send `email`, `phone`, or both. `ip` is optional: the address of the person signing up, as seen by your flow's server. `context` is a free-text label that shows up in the logs.

```json
{
  "decision": "block",
  "would_block": false,
  "email": {
    "valid": true,
    "decision": "block",
    "reason": "rule_blocked",
    "rule_id": "25c44cc1-…",
    "would_block": null,
    "normalized": "ivan@mail.ru",
    "domain": "mail.ru"
  },
  "phone": {
    "valid": true,
    "decision": "allow",
    "reason": "ok",
    "rule_id": null,
    "would_block": null,
    "e164": "+447400123456",
    "country": "GB",
    "line_type": "mobile"
  },
  "ip": {
    "valid": true,
    "decision": "allow",
    "reason": "ok",
    "rule_id": null,
    "would_block": null,
    "normalized": "203.0.113.7"
  }
}
```

The top-level `decision` is `block` if any field is blocked. The same outcome is also sent as response headers (`X-Xerobee-Decision`, `X-Xerobee-Email-Reason`, `X-Xerobee-Phone-Reason`, `X-Xerobee-Ip-Reason`) for callers without a JSON parser.

| Reason | Meaning |
|---|---|
| `ok` | Valid, and no rule matched |
| `rule_allowed` / `rule_blocked` | One of your rules decided; see `rule_id` |
| `invalid_syntax` | Not an email address |
| `disposable_domain` | On the built-in throwaway-provider list |
| `no_mail_server` | The domain has no mail or address records |
| `invalid_number` | Not a valid phone number |
| `velocity_limit` | Too many checks shared this number, prefix, country, address, domain, or IP in a short time |
| `invalid_ip` | The `ip` sent could not be read. It is ignored and never blocks |

### IP addresses

When a check carries an `ip`, two things apply to it:

- **IP rules.** A rule can allow or block one address (`203.0.113.7`) or a range (`203.0.113.0/24`, `2001:db8::/32`). An exact address beats a range, a narrower range beats a wider one, and allow wins a tie. Rules can run in preview.
- **A per-IP velocity limit.** "The same IP address" on the Limits page caps how many checks one address may make in a window.

IPv4 and IPv6 are both accepted. An IPv4 address written in IPv6 form (`::ffff:203.0.113.7`) is treated as the IPv4 address. An `ip` that is missing, empty, or unreadable never blocks a check. Logs keep only the network part (`203.0.113.*`).

The address is only as trustworthy as where the flow read it from: take it from the server's view of the request, never from what a mobile app or browser sends in its payload. Xerobee does not look up an address's country or whether it is a VPN.

### Preview mode

When a value is allowed only because the matching block rule or built-in check is in preview, `decision` stays `allow`, the top-level `would_block` is `true`, and that field's `would_block` says what would have blocked it:

```json
"email": { "decision": "allow", "reason": "ok", "rule_id": null, "would_block": { "reason": "rule_blocked", "rule_id": "25c44cc1-…" } }
```

A rule in preview never overrides an enforced rule, even when it is more specific. It does take over from the built-in disposable list, the same way an allow rule does: a block rule in preview on a listed domain lets that domain through, flagged as "would block", until you enforce the rule. A domain that can't receive mail is still blocked.

The dashboard points out these conflicts. A rule that lets through a domain the built-in list would block (an allow rule, or a block rule in preview) is marked "Overrides the built-in list" on the Rules page, the same note appears when you add such a rule, and the test box says when an address was allowed only because one of your rules took priority. The logs mark these checks as "Would block". The `X-Xerobee-Would-Block` response header carries the same flag.

Errors use `{"error": {"code", "message"}}` with status 400 (bad request), 401 (missing headers, unknown or revoked key, stale timestamp, or wrong signature), or 429 (rate limited).

### Signing requests

Each API key is a key ID (`xb_live_…`, public) and a secret (`xbs_…`, shown once). The secret is never sent; it signs each request:

1. Take the current Unix time in seconds as the timestamp.
2. Compute HMAC-SHA256 over `<timestamp>.<body>` using the secret, where the body is the exact bytes you send.
3. Send the key ID, the timestamp, and the hex-encoded result in the three `X-Xerobee-*` headers.

The server rejects timestamps more than five minutes from its own clock. Within that window a captured request can be replayed, which is acceptable here because a check changes nothing except the logs.

```bash
BODY='{"email": "someone@example.com", "context": "registration"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$XEROBEE_SECRET" -hex | sed 's/^.* //')

curl -X POST $XEROBEE_URL/v1/check \
  -H "Content-Type: application/json" \
  -H "X-Xerobee-Key: $XEROBEE_KEY_ID" \
  -H "X-Xerobee-Timestamp: $TS" \
  -H "X-Xerobee-Signature: $SIG" \
  -d "$BODY"
```


### Velocity limits

A velocity limit stops a burst of checks that have something in common. Its main use is SMS pumping, where a bot requests codes for many numbers in one range: Xerobee is asked before the flow sends anything, so each blocked check is a message not paid for.

Each app has its own limits, set on the Limits page. A limit counts one of:

- phone numbers with a given prefix, such as `+923`
- phone numbers in a given country, or in each country separately
- checks of the same phone number
- email addresses on a given domain, or on each domain separately
- checks of the same email address
- checks from the same IP address

and allows a number of them in any minute, 10 minutes, hour, or 24 hours. A limit of 20 lets 20 through in the window and blocks the next, with reason `velocity_limit` and a `limit_id` on the email or phone result.

- Blocked checks still count, so a burst that keeps coming stays blocked until it slows down.
- A limit can run in preview, where it reports `would_block` and counts how often it would have tripped without blocking.
- A value let through by an allow rule is neither counted nor limited.
- Test-mode keys and the dashboard test box are checked against the current counts but don't add to them.
- Counts are stored as keyed hashes, never the raw number or address, and are deleted after 24 hours.

### Rate limits

| Limit | Default | Setting |
|---|---|---|
| Checks per API key | Set by the plan | "Checks per key per minute" on the plan, or an override |
| Rejected credentials per client address | 20 a minute | `RATE_LIMIT_FAILED_AUTH_PER_MINUTE` |
| Failed dashboard sign-ins per client address | 10 per 15 minutes | `RATE_LIMIT_FAILED_LOGINS_PER_15_MINUTES` |

Each limit refills evenly, so a plan with 300 a minute allows a burst of 300 and then five a second. Every authenticated response carries `X-RateLimit-Limit` and `X-RateLimit-Remaining`. A refused request gets status 429 with the code `rate_limited` and a `Retry-After` header in seconds.

Once an address has used up its failed sign-ins, the dashboard refuses further attempts from it, correct password or not, until the allowance refills (one attempt every 90 seconds at the default). Successful sign-ins don't count.

The counters are held in the app's memory: they reset when it restarts, and if you run several instances each enforces its own copy of the limit. The Java client treats a 429 like any other failure, so with `XEROBEE_FAIL_OPEN` on, a rate-limited signup is let through.

Notes:

- Phone numbers must be in international format. A missing `+` is added, and a leading `00` is treated as `+`.
- A DNS failure during the mail-server lookup never blocks; only a definite "no such domain" does.
- A country rule for `GB` does not cover Guernsey, Jersey, or the Isle of Man, which share `+44` but have their own country codes (`GG`, `JE`, `IM`).
- Test-mode keys (`xb_test_…`) run the same rules but are not logged and do not count towards rule hits.

## Apps

An organisation has one or more apps, for example one for production and one for development. Each app has its own:

- rules
- built-in check settings (the disposable list and the mail-server check)
- API keys
- logs and stats

Every API key belongs to exactly one app, and a check made with that key uses that app's rules and settings. To replace a key, create a new one in the same app, move the flow to it, and revoke the old one; the app's rules are untouched.

The app menu in the dashboard's top bar chooses which app the Rules, Logs, API keys, and built-in check screens show. Apps are added, renamed, and deleted under Settings. An app can't be deleted while it still has an active key, and deleting it removes its rules and logs.

A new organisation starts with one app called "Default app".

## Plans and subscriptions

Every organisation has a subscription to a plan. A plan is a set of limits:

| Limit | What it caps |
|---|---|
| Checks per month | Live checks in a calendar month (UTC). Test-mode keys don't count. |
| Apps, team members | How many the organisation can have. Open invites count as members. |
| Rules per app, velocity limits per app | How many each app can hold. |
| Checks per key per minute | The API rate limit for each key. |
| Days of logs kept | Older log entries are deleted. |

A subscription is in one of four states:

- **Trial:** everything works until the trial's end date.
- **Active:** paying. It can have a paid-until date or no end date.
- **Grace:** for 7 days after a trial or paid period ends, everything still works and the dashboard warns.
- **Inactive:** after the grace period, or at once when suspended or cancelled. The API answers `402` with the code `subscription_inactive`, and the dashboard is read-only. Nothing is deleted.

The monthly allowance has a margin: checks are served up to 120% of it, with dashboard warnings from 80%. Past 120% the API answers `402` with the code `quota_exceeded` until the next month or until the allowance is raised.

The Java client treats a `402` like any other failure. With `XEROBEE_FAIL_OPEN` on, a client whose subscription or allowance has run out has its signups let through unchecked, so they need to be told before it happens. The dashboard shows a banner in both cases.

Each organisation sees its plan, state, usage, and limits under Settings.

### The back office

Platform staff manage every organisation at `/admin`:

- **Clients:** add a client (this creates the organisation, its first app, its subscription, and a one-time invite link for its owner), and see each one's plan, state, usage, and last check. Filters show trials ending within 7 days and clients needing attention.
- **A client's page:** change the plan; extend a running trial or start a new one; mark the client as paying, with or without an end date; suspend or cancel; override any single limit, optionally until a date and with a note; create a new owner invite; keep private notes. Staff can see who a client's members are, but not its rules or logs.
- **Plans:** edit the limits of a plan, which changes them for every client on it, create plans, and archive ones no longer offered.
- **Activity:** every change made in the back office, with who made it.

Staff are users with `platform_admin` set. The owner created at `/setup` is one; to add another, set the column in the database. The back office only opens for accounts with two-step sign-in on, and anyone else who visits `/admin` gets "not found".

Payments are not collected by Xerobee. You invoice a client yourself and mark them as paying.

## Team and roles

Under Team, an owner or admin invites people by email and gives each a role. Each role can also do everything the roles below it can.

| Role | Can |
|---|---|
| Owner | Everything, including renaming the organisation and managing other owners and admins. |
| Admin | Manage apps and API keys, and invite, change, or remove editors and readers. |
| Editor | Add, change, and delete rules, and change the built-in check settings. |
| Reader | View rules, logs, key names, and settings, and use the test box. |

- Xerobee doesn't send email. Creating an invite shows a one-time link to pass on yourself; it expires after 7 days, and inviting the same email again replaces it.
- Nobody can change their own role or remove themselves, so an organisation always has at least one owner.
- Role changes and removals take effect on the person's next page load.
- An owner or admin can create a one-time password reset link (24 hours) for someone they manage, and turn off that person's two-step sign-in if they've lost their authenticator.
- Everyone can change their own password under Settings. Changing or resetting a password signs out that person's other sessions.
- The account created at `/setup` is the organisation's first owner.

Roles are defined in `src/lib/roles.ts` and enforced in the server actions, not only hidden in the interface.

## Two-step sign-in

Each dashboard user can turn on two-step sign-in under Settings. It works with Google Authenticator, 1Password, Authy, and any other app that supports time-based codes.

- Setup shows a QR code and asks for one code from the app before anything is enforced.
- Switching it on shows eight single-use recovery codes, once. Each works in place of an app code.
- Turning it off needs a current code or a recovery code.
- A code is accepted once, and wrong codes count towards the failed sign-in limit.

If someone loses both their authenticator and their recovery codes, an owner or admin who manages them can turn it off from Team. For a sole owner, reset it in the database, then sign in with the password and set it up again:

```sql
UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_last_step = NULL, recovery_code_hashes = NULL WHERE email = 'person@example.com';
```

## Using it from an Agama flow

Copy [integrations/agama/XerobeeClient.java](integrations/agama/XerobeeClient.java) into the project's `lib/` folder, then add to the flow's section of `project.json`:

```json
"XEROBEE_URL": "https://your-xerobee-host",
"XEROBEE_KEY_ID": "xb_live_...",
"XEROBEE_SECRET": "xbs_...",
"XEROBEE_FAIL_OPEN": "true"
```

Call it from the flow's Java, once after the profile step (email only) and once after the mobile step (phone only):

```java
Map<String, Object> verdict = XerobeeClient.check(flowConfig, email, null, "registration");
if (!((Boolean) verdict.get("allowed"))) {
    // reject with the flow's usual "not accepted" message
}
```

To apply IP rules and per-IP limits, pass the caller's address as a fifth argument:

```java
Map<String, Object> verdict = XerobeeClient.check(flowConfig, null, phone, "change_phone", XerobeeClient.clientIp(flowConfig));
```

`clientIp` reads the address on the server from the `X-Forwarded-For` header, counting from the end of the list because entries at the start can be forged by the caller. `XEROBEE_FORWARDED_HOPS` (default `1`) says how many entries your own proxies add after the caller's address: `1` fits one Google load balancer in front of Cloud Run, `0` when nothing is added after it, `2` when a second proxy sits behind the load balancer. Check it once by submitting from a device whose public address you know and reading the IP column in the logs. `clientIp` returns null if it can't read the request, and the check then runs without an IP.

The client signs each request and has a two-second timeout. The Janssen host's clock must be accurate to within five minutes. With `XEROBEE_FAIL_OPEN` set to `true` (the default), a timeout, an outage, or a rejected key or signature lets the signup continue; set it to `false` to block instead.

## Deploying

The app is one container plus a Postgres database.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string. Required in production. |
| `SESSION_SECRET` | At least 32 characters; signs dashboard sessions. Generate with `openssl rand -hex 32`. |
| `KEY_ENCRYPTION_SECRET` | At least 32 characters; encrypts API signing secrets and authenticator secrets. If it is lost or changed, every API key must be recreated and two-step sign-in must be reset for every user. |
| `PORT` | Defaults to 8080 in the container. |
| `RATE_LIMIT_FAILED_AUTH_PER_MINUTE` | Optional. Rejected credentials allowed per client address per minute; defaults to 20. |
| `RATE_LIMIT_FAILED_LOGINS_PER_15_MINUTES` | Optional. Failed dashboard sign-ins allowed per client address per 15 minutes; defaults to 10. |

### On a single server

[deploy/docker-compose.yml](deploy/docker-compose.yml) runs the app, Postgres, and Caddy (which obtains and renews the HTTPS certificate) on one machine with Docker installed.

1. Point a DNS A record for your hostname at the server, and open ports 80 and 443.
2. Copy `deploy/.env.example` to `deploy/.env` and fill it in.
3. From the `deploy` folder, run `docker compose up -d --build`.
4. Open the hostname and create the admin account straight away; the setup screen is open to whoever reaches it first.

Building the image needs about 2 GB of memory. The database lives in a Docker volume on the server, so set up your own backups.

Migrations in `drizzle/` are applied automatically at startup. After changing `src/db/schema.ts`, run `npm run db:generate` and commit the new migration.

## Layout

| Path | Contents |
|---|---|
| `src/engine/` | The rule engine: pure functions, no database or network. Tested in `engine.test.ts`. |
| `src/lib/` | Database-backed check runner, request signing, DNS and disposable-domain lookups, sessions, secret encryption. |
| `src/app/v1/check/` | The public API endpoint. |
| `src/app/(app)/` | Dashboard pages: rules, limits, logs, API keys, team, settings. |
| `src/db/` | Schema and connection. Every table carries `org_id`. |
| `integrations/agama/` | Java client for Janssen Agama flows. |

## Not built yet

- Taking payments. Subscriptions are marked as paying by hand.
- Public sign-up. Clients are added in the back office.
- Emails for trial reminders; today the warnings are dashboard banners only.
- Managing platform staff from the back office; today it is a database change.
- Deleting a client. Suspending or cancelling keeps all of its data.
- IP country, VPN, proxy, and data-centre detection; today IP rules match addresses and ranges only.
- Sending invite and password reset links by email; today they are copied and passed on by hand.
- A record of who changed what inside an organisation (the back office has one).
- Single-use nonces, which would block replays inside the five-minute window.
