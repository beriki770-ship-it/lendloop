# LendLoop

Borrow what you need. Lend what you don't.

A neighbourhood tool-lending board. Neighbours list tools they are happy to lend, ask to borrow each other's tools for a date range, and get email notifications and overdue reminders sent by n8n.

Stack: Next.js 16 (App Router), Clerk, Convex, n8n, TypeScript, Tailwind.

How this was built: I wrote it with AI coding agents (Claude Code) under my direction, and I reviewed the design, the security decisions and the test results. The assignment allows LLM-written code, and I would rather say so plainly.

## What it does

- **Public page** (`/`): tagline, the list of tools that can be borrowed right now (name and category only) and a "Sign in to lend or borrow" button wired to Clerk.
- **Signed in** (`/app`):
  - All tools, with availability and a category filter. Request any tool that is not yours for a date range.
  - My listings: add, edit and delete your own tools.
  - My requests: what you asked to borrow and what happened to it.
  - Incoming requests: approve or decline requests for your tools, and mark a loan as returned.
  - Every loan shows its recent automation activity, e.g. "Reminder sent 2 days ago" or "Notification failed 3 minutes ago".
- **Admin** (`/app/admin`): remove any listing, see all loans, mark a member as Trusted Lender.

## Architecture

```
 Browser (Next.js)                         Convex                                    n8n (Docker)
 ─────────────────                         ──────                                    ────────────
 Clerk sign-in ──JWT──▶ queries/mutations ─ ctx.auth + RBAC checks
                         │ request / approve / decline / return
                         └─ scheduler ─▶ notify.sendLoanEvent ──HMAC POST──▶ "loan event notification"
                                         (retries 5x, records                verify sig ─▶ email user
                                          sent/failed on the loan)            (error ─▶ error workflow)

                        http GET /n8n/overdue-loans  ◀──HMAC──  "daily overdue reminders" (08:00)
                        http POST /n8n/reminders     ◀──HMAC──  email each borrower, write back
                         └─ idempotent per loan+day              sent / failed per reminder
                                                                  "error handler" ─▶ email ops
```

| Folder | What is in it |
| --- | --- |
| `convex/schema.ts` | Tables: `users`, `tools`, `loans`, `automationEvents` |
| `convex/lib/auth.ts` | `requireUser`, `requireAdmin`, the admin allowlist. Every function goes through these. |
| `convex/users.ts`, `tools.ts`, `loans.ts` | Public queries and mutations, each with its own ownership/role check |
| `convex/notify.ts` | Builds the minimal notification payload, signs it, sends it to n8n, retries with backoff |
| `convex/http.ts`, `automation.ts` | The two HTTP endpoints n8n calls, and the idempotent write-back |
| `convex/lib/hmac.ts` | Signing and verification (HMAC-SHA256, replay window, constant-time compare) |
| `convex/rbac.test.ts` | Tests for the access rules, data minimisation and idempotency |
| `src/app` | Pages. `/` is public, `/app/*` needs a session. |
| `n8n/workflows/*.json` | The three exported workflows (no secrets inside) |
| `n8n/scripts/build-workflows.py` | Generates those JSON files so the embedded JavaScript stays readable |
| `docker-compose.yml`, `n8n/setup.sh` | Local n8n plus Mailpit, and the import/activate script |
| `scripts/e2e-smoke.mjs` | Drives the whole stack with real Clerk tokens and checks the emails arrived |

## Local setup

Requirements: Node 20+, Docker.

```bash
npm install

# 1. Clerk. Without an account this creates a temporary dev instance and
#    writes the keys to .env.local. With an account, copy the keys instead.
npx clerk@latest init --accountless

# 2. Convex. Without an account this runs a local backend on :3210/:3211.
CONVEX_AGENT_MODE=anonymous npx convex dev      # keep it running
```

Clerk has to issue a token Convex accepts. Either turn on the Convex integration in the Clerk dashboard, or create a JWT template named `convex` with `"aud": "convex"` (that is what I did for the accountless instance, through the Clerk Backend API `POST /v1/jwt_templates`, since accountless instances have no dashboard until claimed).

Then set the Convex environment variables (they live in Convex, not in a file):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
npx convex env set ADMIN_CLERK_USER_IDS user_abc123            # comma separated Clerk user ids
npx convex env set CONVEX_TO_N8N_SECRET  $(openssl rand -hex 32)
npx convex env set N8N_TO_CONVEX_SECRET  $(openssl rand -hex 32)
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-event
```

n8n:

```bash
cp n8n/.env.example n8n/.env   # same two secrets as above, plus N8N_ENCRYPTION_KEY
docker compose up -d
./n8n/setup.sh                 # imports the SMTP credential and the workflows, activates them
```

Run the app:

```bash
npm run dev    # http://localhost:3000
```

Emails sent by the workflows land in Mailpit at http://localhost:8025. n8n's editor is at http://localhost:5678.

**Linux firewall note.** n8n in Docker reaches the Convex backend on the host through `host.docker.internal`. On my machine `ufw` drops traffic from the Docker bridge to the host, so I ran n8n and Mailpit with `network_mode: host` through a local override file (and `CONVEX_SITE_URL=http://127.0.0.1:3211`). Docker Desktop on macOS and Windows does not need this.

### Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex client URL |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk keys |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Issuer Convex trusts for Clerk JWTs |
| `ADMIN_CLERK_USER_IDS` | Convex | Who is an admin |
| `CONVEX_TO_N8N_SECRET` | Convex and `n8n/.env` | Signs Convex → n8n webhooks |
| `N8N_TO_CONVEX_SECRET` | Convex and `n8n/.env` | Signs n8n → Convex calls |
| `N8N_REQUEST_WEBHOOK_URL` | Convex | The n8n webhook for loan events |
| `N8N_ENCRYPTION_KEY` | `n8n/.env` | Encrypts credentials stored in n8n |
| `OPS_ALERT_EMAIL` | `n8n/.env` | Where the error workflow sends alerts |
| `CONVEX_SITE_URL` | `docker-compose.yml` | Base URL of the Convex HTTP endpoints, as seen from n8n |

## Tests

```bash
npm run typecheck
npm run lint
npm test                                            # vitest + convex-test
node --env-file=.env.local scripts/e2e-smoke.mjs    # needs the full stack running
```

`npm test` (14 tests) proves, among other things, that:

- a user who does not own a tool cannot approve, decline or mark returned a request for it, and cannot edit or delete it
- the borrower cannot approve their own request
- a non-admin cannot remove someone else's listing, set Trusted Lender (not even on themselves), list members or see all loans
- an admin can do those things, but cannot rewrite someone else's listing
- signed-out calls are rejected
- the public list returns exactly `{ name, category }`
- the reminder write-back is idempotent, and a later "sent" upgrades an earlier "failed" for the same day
- the HTTP endpoint rejects unsigned, tampered and stale requests
- impossible dates such as `2099-99-99` are rejected

## Roles and access control

Two roles, `admin` and `user`, stored in the Convex `users` table. The role is set server-side from the `ADMIN_CLERK_USER_IDS` allowlist every time the user loads the app, so nobody can grant themselves admin from the client, and removing someone from the list takes effect on their next visit.

All checks run inside Convex functions. The UI hides buttons for convenience, and `src/proxy.ts` sends signed-out visitors to sign-in, but neither is a security boundary. Identity always comes from `ctx.auth` (the JWT Convex verified against Clerk), never from a function argument.

| Action | Who |
| --- | --- |
| List, edit a tool | Owner |
| Delete a tool | Owner (not while it is on loan), or admin |
| Request to borrow | Any signed-in user, not for their own tool |
| Approve, decline | Owner of the tool |
| Mark returned | Owner of the tool. The lender confirms the tool is back; otherwise a borrower could close a loan for a tool that never came back. |
| See all loans, set Trusted Lender, list members | Admin |

When a listing is removed, its pending requests are declined (and the borrowers notified) instead of being left dangling. An approved loan stays open even if an admin removes the listing: the borrower still has the tool, so overdue reminders keep going until the owner marks it returned.

## Integration security and reliability

**Signatures in both directions.** Every call between Convex and n8n carries `x-lendloop-timestamp` and `x-lendloop-signature`, where the signature is `hex(HMAC-SHA256(secret, "{timestamp}.{METHOD}.{path}.{body}"))`. Binding the method and path means a captured signature cannot be replayed against the other endpoint. The receiver rejects anything outside a 5 minute window and compares in constant time. Each direction has its own secret, so a leak on one side does not let an attacker forge the other.

- Convex verifies in `convex/http.ts`. Every failure returns the same `401`; the reason only goes to the log.
- n8n verifies in the "Verify signature" Code node before anything else runs. An invalid request gets a `401` and nothing is sent.

**Secrets** live in Convex environment variables, `n8n/.env` (git-ignored) and n8n's encrypted credential store. The workflow JSON reads them with `$env.…` and references the SMTP credential by id only. The committed SMTP credential is for the local Mailpit catcher and has no password.

**Idempotent write-backs.** A reminder is identified by `{loanId}:{YYYY-MM-DD}`. Convex keeps at most one record per key: a repeat call returns `duplicate`, and a "sent" after a "failed" on the same day updates the record. The overdue endpoint also skips loans already reminded today, so re-running the workflow does not email anyone twice.

Notifications carry an `eventId` that stays the same across Convex's retries. n8n remembers delivered ids (workflow static data, pruned after a day) and answers a repeat with `200` without sending a second email. That covers a retry after a lost response and a replay of a captured request inside the 5 minute window. The id is stored only after the email went out, so a failed send is still retried.

**Retries and visible failures.**

- Convex → n8n: the notification runs in a scheduled action after the mutation commits, so a slow or down n8n never blocks the user. On failure it retries with backoff (2, 4, 8, 16 s), then records `notification_failed` on the loan, where the UI shows it.
- In n8n: HTTP and email nodes retry (3 tries). A reminder that still cannot be emailed goes down the error branch and is written back as `failed`, so it shows on the loan. Any workflow that errors triggers the "error handler" workflow, which emails `OPS_ALERT_EMAIL` with the workflow, execution link, failed node and error message, but not the payload.
- n8n keeps every execution, successful or not, so the execution list is an audit trail.

## Data minimisation

- The public query returns tool name and category, nothing else: no ids, no owner, no description.
- Signed-in users see the other person's name on a loan, never their email.
- Email addresses are stored only to address notifications. The admin member list shows names and the trust flag, not emails.
- The loan-event webhook carries the recipient's name and email, the other party's name, tool name, dates and status. It does not carry user ids, descriptions or anything about other loans. The overdue endpoint returns the same kind of minimum per loan.
- The ops alert says where and why a run failed and links to the execution; it does not copy the payload into an email.

## What I verified end to end

On 1 December 2026, against a Clerk accountless dev instance, a local Convex backend and n8n 3.4.1 in Docker:

- `scripts/e2e-smoke.mjs` created two Clerk users, minted real `convex` JWTs and drove Convex like the browser would. All 6 checks passed: anonymous create rejected, public list shape, request email to the lender, borrower cannot approve own request, approval email to the borrower, activity shown on the loan.
- The overdue workflow, run twice: first run sent 1 reminder and Convex answered `created`; second run found nothing to send.
- With Mailpit stopped: the reminder went down the error branch and was written back as `failed`. After restarting Mailpit, the next run sent it and Convex answered `updated`. One record for that key.
- Replaying a signed write-back returned `duplicate`; a stale timestamp and a tampered signature returned `401`; an unsigned webhook got `401` from n8n.
- Posting the same signed loan event to n8n three times produced one email and three `200` responses.
- A production-mode webhook failure (unknown event type) triggered the error workflow, which emailed ops.
- With n8n stopped, Convex retried and then recorded `notification_failed` on the loan with the reason.
- Signed in through a Clerk sign-in token in headless Chrome, every `/app` page rendered with real data at 1280 px and 390 px.

Not verified: the sign-up flow by hand in a normal browser, and n8n Cloud. Error workflows in n8n do not fire for manual or CLI runs, only for trigger and webhook runs, so I tested that path through the webhook.

## What I would change for production

- **Hosting and accounts.** A real Clerk application with the Convex integration turned on, a Convex cloud deployment, n8n on a managed host or n8n Cloud behind HTTPS. Separate dev and prod secrets.
- **Email.** A transactional email provider (Postmark, SES) with SPF, DKIM and DMARC, configured as an n8n credential. Mailpit is only for local work.
- **Raw-body verification in n8n.** The Code node verifies the signature over `JSON.stringify` of the parsed body. That reproduces Convex's bytes exactly because Convex sends compact `JSON.stringify` output, but verifying over the raw request bytes is more robust against any future sender.
- **Durable de-duplication.** The delivered-event list lives in n8n workflow static data, which is lost if the workflow is re-imported. In production I would keep it in an n8n Data Table or Redis.
- **Secrets out of the Code node environment.** `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` lets every Code node read the whole container environment. Fine for a single-owner instance; on a shared one I would sign in a small custom node or a sidecar that holds the secret.
- **Replay of the overdue GET.** A captured signed `GET /n8n/overdue-loans` can be replayed inside the 5 minute window. Adding a nonce, or making it a signed `POST` with a request id that Convex remembers, would close that.
- **Secret rotation.** Accept two secrets per direction during a rotation window.
- **Rate limits** on request creation and listing creation (for example the Convex rate-limiter component), and stricter input limits.
- **Pagination** for the tool lists and the admin views, which currently read whole tables. Fine for a neighbourhood, not for a city.
- **Time zones.** Dates are UTC `YYYY-MM-DD`. A real product would store the community's time zone and compute "overdue" there.
- **Availability.** A tool counts as "on loan" from approval until return, even when the loan starts next week. A real calendar view would be better.
- **Admin role.** The env allowlist is simple and auditable. With more admins I would move it to Clerk roles or organisation permissions and keep the Convex check.
- **Monitoring.** Alert when Convex logs `notification_failed`, track the n8n error workflow, and watch execution history size.
- **Data retention.** Delete or anonymise old loans and automation events after a set period, and handle account deletion through a Clerk webhook.
