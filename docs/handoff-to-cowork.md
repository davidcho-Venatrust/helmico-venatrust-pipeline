# Handoff to Co-work

> **Status:** ready for the Co-work session.
> Phase 0 + Phase 2 are complete: scaffolding, mock backend, refactored frontend, seed extractor, migration script (un-run), Vercel config.

This document is the punch list for the Co-work session that turns local-dev into production. Treat it as a runbook.

---

## What you're inheriting

- A working frontend that talks to a local Express mock at `http://localhost:4000`
- A migration script that pushes `seed.json` into a Google Sheets workbook with the correct schema
- A complete API contract in [`docs/api-contract.md`](api-contract.md)
- A canonical schema in [`docs/data-model.md`](data-model.md)
- AI prompts already extracted into [`SPEC.md §5`](../SPEC.md#5-ai-prompt-fidelity) — port them verbatim into n8n; do not rewrite

## What you're building

1. **n8n workflows** — one per webhook in `docs/api-contract.md`
2. **Google Sheets workbook** — provisioned by the migration script
3. **Production frontend** — same `frontend/index.html` with `BACKEND_URL` swapped
4. **Vercel deploy** behind Cloudflare Access

---

## Step 1 — Provision Google Sheets

1. In a Google account that the team owns (not a personal one), create a new spreadsheet titled **"Venatrust Pipeline (prod)"**.
2. Copy the spreadsheet ID from the URL (`https://docs.google.com/spreadsheets/d/<ID>/edit`).
3. Create a service account in Google Cloud:
   - Project: `venatrust-pipeline` (create new)
   - Enable the **Google Sheets API**
   - Create service account `pipeline-writer@…iam.gserviceaccount.com`
   - Generate a JSON key, save it as `~/.config/venatrust/service-account.json` (or wherever the deploy host expects it)
4. Share the spreadsheet with the service-account email, role **Editor**.

## Step 2 — Run the migration

```bash
cd migrations
cp ../.env.example .env
# Edit .env:
#   GOOGLE_SHEETS_ID=<id from step 1>
#   GOOGLE_SERVICE_ACCOUNT_JSON=/absolute/path/to/service-account.json
node extract-seed.js                # regenerate seed.json from original-v6.html
node seed-to-sheets.js --dry-run    # confirms columns + env, writes nothing
node seed-to-sheets.js              # idempotent push; safe to re-run
```

Expected end state — 22 RFPs, 9 competitors, 7 TAM segments, 7 global RFPs, 6 unofficial prospects, 2 users, plus empty `activities` tab.

After migration, log into Sheets and **freeze row 1** on every tab.

## Step 3 — Build n8n workflows

Each webhook in `docs/api-contract.md` is one n8n workflow. Use **Webhook → ... → Respond to Webhook** as the spine.

**Auth check** at the top of every workflow:
- Verify `Authorization: Bearer <env.WEBHOOK_TOKEN>`
- Verify `X-User` header is non-empty
- (Phase 4) Cross-check `X-User` against the `users` tab and bounce inactive users

**Read/write contract:**
- Read entire tab → `Google Sheets: Get Rows`
- Find by id → `Filter` step
- Append → `Google Sheets: Append Row`
- Update → `Google Sheets: Update Row` keyed on `id`
- Delete → in fact **update** `status` to `ARCHIVED` (soft-delete)

**Workflow checklist:**

| Workflow                       | Notes                                                                            |
|-------------------------------|----------------------------------------------------------------------------------|
| `GET /webhook/pipeline`       | Fan out: read all 7 tabs in parallel, merge into one envelope                    |
| `POST /webhook/rfp`           | Generate `id`, default missing fields, append to `rfps`, append `RFP created` activity |
| `PATCH /webhook/rfp/:id`      | Diff old vs. new; if `pipelineStage` or `status` changed, append a `*_change` activity |
| `DELETE /webhook/rfp/:id`     | Update `status` to `ARCHIVED`; append `status_change` activity                   |
| `POST /webhook/rfp/:id/activity` | Validate `type ∈ {note,call,meeting,email}`; append to `activities`           |
| `POST /webhook/hunt`          | 5 parallel Anthropic calls (Sonnet 4.6 + web_search). Use HUNT_SYSTEM verbatim. Smart bracket-matching JSON parser. Multi-turn fallback if `stop_reason==='tool_use'`. Backend filters past-deadline. |
| `POST /webhook/verify/:id`    | Opus 4.7 + web_search. Verify-system prompt verbatim. Persist to `aiIntel`, `verificationStatus`, `lastVerified` |
| `POST /webhook/strategy/:id`  | Opus 4.7. Strategy prompt verbatim. Persist to `actionPlan`                      |
| `POST /webhook/proposal/:id`  | Opus 4.7. Proposal prompt verbatim. Persist to `draftProposal`                   |
| `POST /webhook/competitor/:id/verify` | Opus 4.7 + web_search. Persist to competitor's `aiIntel`                |
| `GET /webhook/kpis`           | Calculate weighted pipeline + win rate + days-in-stage from `rfps` + `activities` |
| `POST /webhook/export/csv`    | Read filtered rows; write to a Drive folder; return signed URL                   |
| `GET /webhook/pdf-proxy`      | n8n HTTP Request node fetches the URL, returns bytes with permissive CORS        |

**Models:**
- Hunt → `claude-sonnet-4-6`
- Verify / Strategy / Proposal / Competitor verify → `claude-opus-4-7`

**AI prompts to copy verbatim** (location in original):
- HUNT_SYSTEM — `frontend/reference/original-v6.html` lines 879–903
- HUNT_QUERIES — lines 868–877 (5 queries; interpolate today + year at runtime)
- Verify system+user — lines 709, 711–722
- Strategy system+user — lines 756–774
- Proposal system+user — lines 803–836
- Competitor verify — lines 1483–1495

## Step 4 — Wire the frontend to n8n

In `frontend/index.html`:
```js
const BACKEND_URL = 'https://venatrust.n8n.cloud';   // or your n8n host
const BEARER_TOKEN = ???;                            // see auth note below
```

**Bearer-token decision (open question — confirm with David):**
- **Option A (simpler):** bake the bearer at build time as a Vercel environment variable injected via a Vercel rewrite or a `<script>` tag. Works because Cloudflare Access already gates the page, so leaking the token to authed users is acceptable.
- **Option B (cleaner):** Cloudflare Worker in front of n8n, which adds the Authorization header server-side. Frontend never sees the token.

David's gut said Option A is fine for v1; revisit if the token ever needs rotation.

## Step 5 — Deploy

```bash
# Push the repo to GitHub (private)
gh repo create helmico/venatrust-pipeline --private --source . --push

# Vercel — connect the repo, root directory `frontend/`
# Build command: (none)
# Output directory: .
```

Verify the live URL serves `index.html`. Expect a 401 on the API since `BEARER_TOKEN` is wrong; fix per Step 4.

## Step 6 — Cloudflare Access

1. In Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted
2. App URL: the Vercel domain
3. Identity providers: Google (Mark + David's accounts)
4. Policy: allow `@venatrust.com` and `@helmico.com` emails
5. Verify: open the URL in an incognito window — Google login flow → app loads.

## Step 7 — Smoke test

Log in as Mark, then as David, then verify:
- [ ] Pipeline loads with 22 seeded RFPs
- [ ] Add a new RFP → appears in the list, gets a `RFP created` activity
- [ ] Change a stage → activity log shows `stage_change`
- [ ] Log a call note → appears at top of activity log
- [ ] Run hunt → returns real opportunities (not mocks); verify `[MOCK]` does NOT appear
- [ ] Verify an RFP → web-search-backed AI text returned
- [ ] Strategize / Draft Proposal → real Opus output
- [ ] Verify a competitor → real intel
- [ ] Archive an RFP → disappears from the list, status set to ARCHIVED in Sheets

If any item fails, fix in n8n before declaring done.

---

## Open questions for David before launch

These are tracked in [`SPEC.md §9`](../SPEC.md#9-open-questions-to-surface-to-david-before-going-live):

1. Bearer-token provisioning — Option A vs. B above
2. `X-User` source — should the frontend use the Cloudflare Access JWT (`Cf-Access-Authenticated-User-Email`) instead of localStorage?
3. Activity-log retention — cap or paginate?
4. CSV export columns/labels — what does Mark want to see in Monday meetings?
5. Hunt cache — keep client-side 180min, or move to backend?

## After launch

- Phase 3 (Executive view): kanban + KPIs + sparkline + CSV export. New session, new context.
- Add the rest of Mark's BD team to the `users` tab once they're onboarded.
- Set up an n8n cron at 06:00 ET to run the hunt daily and email a digest to active users.
