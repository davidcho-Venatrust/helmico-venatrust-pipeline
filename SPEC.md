# Venatrust Pipeline — SPEC

This is the canonical spec for the Helmi Co × Venatrust pipeline tracker. Anything in this file overrides assumptions made in code. If code disagrees with this doc, fix the code.

---

## 1. Project context

**Client:** Mark Cooper, Venatrust (election-integrity tech company)
**Vendor:** Helmi Mirek Co. LLC d/b/a Helmi Co (David Cho, Managing Member)
**Origin:** Refactor of `frontend/reference/original-v6.html` — a 1,714-line single-file HTML prototype called "RFP Tracker v6"
**Goal:** Turn a single-user, browser-key-leaking prototype into a multi-user pipeline tool that the BD team uses for Monday executive meetings

**What's changing vs. v6:**
- Anthropic and SAM.gov keys move to a backend; nothing sensitive lives in the browser
- Password gate is removed (Cloudflare Access takes its place at deploy time)
- Per-user identity (no shared password), with `owner` and activity logs per RFP
- Pipeline-stage workflow added (Lead → Qualified → … → Awarded/Lost/No-Bid)
- KPI/executive view planned for Phase 3

**What's staying:**
- Visual design (dark theme, JetBrains Mono, card-based UI)
- AI prompts for hunt, verify, strategy, proposal — verbatim
- Five hunt queries, deadline-filter logic, JSON parser
- Tabs: RFP Tracker, Daily Hunt, TAM, Competitors, Global RFPs, Unofficial Prospects

---

## 2. Architecture

```
┌──────────────────────┐     HTTPS + Bearer + X-User      ┌──────────────────────┐
│  Static frontend     │ ───────────────────────────────► │  n8n Cloud Pro       │
│  (single HTML file)  │ ◄─────────────────────────────── │  webhooks            │
│  served by Vercel    │           JSON                   └─────────┬────────────┘
│  behind CF Access    │                                            │
└──────────────────────┘                                            │
                                                       ┌────────────▼────────────┐
                                                       │  Google Sheets (DB)     │
                                                       │  one tab per entity     │
                                                       └─────────────────────────┘
                                                                    │
                                                       ┌────────────▼────────────┐
                                                       │  Anthropic API          │
                                                       │  Sonnet 4.6 / Opus 4.7  │
                                                       └─────────────────────────┘
```

For local development, the n8n box is replaced by `mock-server/` — a ~150-LOC Express app with the same wire shape and an in-memory store. The frontend's `BACKEND_URL` constant is the only thing that swaps.

### Models
- **Daily Hunt** (JSON extraction at scale): `claude-sonnet-4-6`
- **Verify, Strategy, Proposal** (long-form analysis with web search): `claude-opus-4-7`
- **Note:** the original v6 used Sonnet for everything. The model choice per task is set in n8n, not in the frontend.

---

## 3. Data model — Google Sheets

One spreadsheet, one tab per entity. Column order MUST match exactly — the migration script and n8n workflows index by header name, so ordering changes break things.

### Tab `rfps`
```
id, jurisdiction, state, level, type, status, pipelineStage, deadline,
estimatedValue, winProbability, owner, description, source, sourceUrl,
rfpDirectUrl, riskScore, lastVerified, verificationStatus, verificationNotes,
nextSteps, addedDate, addedBy, searchTerm, aiIntel, actionPlan, draftProposal
```

| Field              | Type     | Notes                                                                      |
|--------------------|----------|----------------------------------------------------------------------------|
| `id`               | string   | `r_<state>_<short>` for seeded; `r_<timestamp>` for new                    |
| `jurisdiction`     | string   | "North Carolina", "Fulton County, GA", "U.S. EAC"                          |
| `state`            | string   | 2-letter; "DC" for federal                                                 |
| `level`            | enum     | `Federal` \| `State` \| `County` \| `City`                                 |
| `type`             | string   | "EMS Replacement", "Voter Registration System", etc. — free text           |
| `status`           | enum     | `ACTIVE` \| `CRITICAL` \| `PLANNING` \| `MONITORING` \| `AWARDED` \| `CLOSED` \| `ARCHIVED` |
| `pipelineStage`    | enum     | `Lead` \| `Qualified` \| `Pursuing` \| `Proposal Drafted` \| `Submitted` \| `Awarded` \| `Lost` \| `No-Bid` |
| `deadline`         | string   | ISO date `YYYY-MM-DD` OR quarter `YYYY-QN` OR null                         |
| `estimatedValue`   | number   | USD, integer; e.g. `45000000`                                              |
| `winProbability`   | number   | 0–100; weighted-pipeline math uses `estimatedValue * winProbability/100`   |
| `owner`            | string   | email of assigned BD owner                                                 |
| `description`      | string   | free text                                                                  |
| `source`           | string   | "NC SBE", "Fulton County", etc.                                            |
| `sourceUrl`        | string   | portal URL                                                                 |
| `rfpDirectUrl`     | string   | direct PDF URL or null                                                     |
| `riskScore`        | number   | 0–100; from original prototype's heuristic                                 |
| `lastVerified`     | string   | ISO date or null                                                           |
| `verificationStatus`| enum    | `PENDING` \| `VERIFIED` \| `FAILED`                                        |
| `verificationNotes`| string   | free text                                                                  |
| `nextSteps`        | string   | free text                                                                  |
| `addedDate`        | string   | ISO date                                                                   |
| `addedBy`          | string   | email                                                                      |
| `searchTerm`       | string   | original hunt query that surfaced this RFP, if applicable                  |
| `aiIntel`          | string   | last verification AI output                                                |
| `actionPlan`       | string   | last strategy AI output                                                    |
| `draftProposal`    | string   | last proposal AI output                                                    |

### Tab `activities`
One row per event. Used for the per-RFP activity log.

```
id, rfpId, timestamp, author, type, content
```
- `type ∈ {note, call, meeting, email, stage_change, status_change}`
- `stage_change` and `status_change` are auto-created by the PATCH endpoint when those fields change.
- `content` for stage_change: `"Pursuing → Proposal Drafted"`

### Tab `competitors`
Copy `COMP_SEED` structure from `frontend/reference/original-v6.html` lines 419–429 verbatim. Columns: `id, name, hq, threatLevel, marketShare, contractsWon, revenueEst, primarySegment, founded, employees, keyWeakness, technology, certifications, govAssociates, majorContracts, vulnerabilities, differentiatorVs, verificationStatus, lastVerified, aiIntel`. List/object fields are stored as JSON-encoded strings.

### Tab `tam_segments`
Copy `TAM_SEGMENTS` verbatim. Columns: `name, value, pct`.

### Tab `global_rfps`
Copy `GLOBAL_SEED` verbatim. Columns: `id, country, agency, title, status, value, deadline, description`.

### Tab `unofficial`
Copy `UNOFFICIAL_SEED` verbatim. Columns: `id, title, source, signal, state, value, timeline, description`.

### Tab `users`
```
email, displayName, role, active
```
- `role ∈ {admin, bd, viewer}`
- `active` is `TRUE`/`FALSE`
- Initial seed: David Cho (admin), Mark Cooper (admin); add team during onboarding.

---

## 4. Webhook API contract

All endpoints are JSON. POST/PATCH/DELETE require:
- `Authorization: Bearer <WEBHOOK_TOKEN>`
- `X-User: <email>`
- `Content-Type: application/json`

GET endpoints require the same headers. The mock server accepts any non-empty token; n8n will validate against `WEBHOOK_TOKEN`.

| Method | Path                            | Purpose                                                  |
|--------|---------------------------------|----------------------------------------------------------|
| GET    | `/webhook/pipeline`             | All RFPs + activities + users + reference tabs           |
| POST   | `/webhook/rfp`                  | Create RFP                                               |
| PATCH  | `/webhook/rfp/:id`              | Update RFP; auto-logs stage/status change activities     |
| DELETE | `/webhook/rfp/:id`              | Soft delete (status → `ARCHIVED`)                        |
| POST   | `/webhook/rfp/:id/activity`     | Log a note/call/meeting                                  |
| POST   | `/webhook/hunt`                 | Run Daily Hunt; returns array of new opportunities       |
| POST   | `/webhook/verify/:id`           | AI verify (web search)                                   |
| POST   | `/webhook/strategy/:id`         | AI generate pursuit strategy                             |
| POST   | `/webhook/proposal/:id`         | AI draft proposal framework                              |
| POST   | `/webhook/competitor/:id/verify`| AI verify competitor                                     |
| GET    | `/webhook/kpis`                 | Weighted pipeline + win-rate + days-in-stage             |
| POST   | `/webhook/export/csv`           | Returns signed URL to a Monday-meeting-ready CSV         |
| GET    | `/webhook/pdf-proxy?url=...`    | CORS-safe PDF passthrough (replaces corsproxy.io)        |

Full request/response examples in `docs/api-contract.md`.

### Auth model in the frontend
- On first load, the frontend hits `GET /webhook/pipeline` (returns users in the response).
- If `localStorage['vt-user']` is unset, prompt user to pick from the dropdown of active users.
- Selection is stored in `localStorage['vt-user']` and sent as `X-User` on every subsequent request.
- Bearer token is read from a build-time constant or a one-time prompt; in production, Cloudflare Access provides identity AND the bearer token is provisioned server-side via a fetch interceptor (Co-work session will wire that up).

### Rate limits & retries
- `/webhook/hunt` may take up to 90s — frontend uses a 120s timeout.
- AI endpoints (`/verify`, `/strategy`, `/proposal`) use 60s timeout.
- All others use 15s timeout.
- On 429 or 529, frontend retries once after 5s.

---

## 5. AI prompt fidelity

**These prompts must be ported verbatim from `frontend/reference/original-v6.html` into the n8n workflows. Do not rewrite, "improve", or paraphrase them.**

| Prompt              | Original location              | Used by n8n workflow         |
|---------------------|-------------------------------|------------------------------|
| `HUNT_SYSTEM`       | lines 879–903                  | `/webhook/hunt`              |
| `HUNT_QUERIES` (×5) | lines 868–877                  | `/webhook/hunt`              |
| Verify system+user  | lines 709, 711–722             | `/webhook/verify/:id`        |
| Strategy system+user| lines 756–774                  | `/webhook/strategy/:id`      |
| Proposal system+user| lines 803–836                  | `/webhook/proposal/:id`      |
| Hunt strategy       | lines 1325, 1326–1342          | reused by `/webhook/strategy/:id` for hunt items |
| Hunt proposal       | lines 1363, 1366–1382          | reused by `/webhook/proposal/:id` for hunt items |
| Competitor verify   | lines 1483, 1484–1495          | `/webhook/competitor/:id/verify` |

Date templating: `HUNT_QUERIES` and `HUNT_SYSTEM` interpolate today's date and current year. n8n must compute these at runtime, not bake them into the prompt.

JSON parsing: the original uses smart bracket-matching (lines 1214–1230) that handles markdown links in trailing prose. Port this logic into the n8n hunt workflow.

Multi-turn fallback: if `stop_reason === 'tool_use'` with no text blocks, send a follow-up message asking for the array (lines 1134–1166). Port this.

---

## 6. Pipeline stages and KPI math

```
Lead → Qualified → Pursuing → Proposal Drafted → Submitted → Awarded
                                                          ↘ Lost
                                                          ↘ No-Bid
```

- `Awarded` / `Lost` / `No-Bid` are terminal stages.
- Moving to a terminal stage should NOT auto-archive — let the user decide.
- Default stage on RFP creation: `Lead`.
- Stages map loosely to win-probability defaults; users can override:
  - Lead → 10%
  - Qualified → 25%
  - Pursuing → 40%
  - Proposal Drafted → 55%
  - Submitted → 65%
  - Awarded → 100%
  - Lost / No-Bid → 0%

**Weighted pipeline** = `Σ (estimatedValue × winProbability/100)` for non-terminal RFPs.

**Win rate** = `count(Awarded) / count(Awarded + Lost)` over a trailing 90-day window.

**Days in stage** = `now - timestamp(last stage_change activity for that RFP)`.

KPI endpoint returns:
```json
{
  "weightedPipeline": 145000000,
  "weightedPipelineByStage": { "Lead": 12000000, "Qualified": 35000000, ... },
  "winRate": 0.42,
  "daysInStage": [{ "rfpId": "r_nv_voting", "stage": "Pursuing", "days": 14 }],
  "ownerLoad": { "mark@venatrust.com": 8, "david@helmico.com": 3 },
  "sparkline": [120, 125, 132, 140, 145]
}
```

---

## 7. Phased plan

### Phase 0 — Bootstrap (this session)
Scaffolding, docs, original copied to reference, no code yet. **Stop and check in with David.**

### Phase 2 — Frontend refactor + mock server
1. `mock-server/server.js` — Express stub of every webhook
2. `migrations/extract-seed.js` — pull seeds out of original-v6.html
3. `frontend/index.html` — refactored thin client
   - rip out `CONFIG`, password gate, hardcoded keys, key banner
   - replace direct Anthropic calls + corsproxy.io with `BACKEND_URL` calls
   - "Who are you?" first-load picker → `localStorage['vt-user']`
   - Add RFP modal, edit/delete, stage dropdown, win-prob slider, owner dropdown
   - Activity log per RFP
   - Replace `alert()` with `toast()`
   - Wrap localStorage writes in try/catch
4. Manual smoke test against mock
5. `migrations/seed-to-sheets.js` — Sheets pusher (don't run; just dry-run)
6. `frontend/vercel.json`
7. Fill in `docs/handoff-to-cowork.md`
8. Commit; push if a remote is provided

### Phase 3 — Executive view (NEW SESSION)
Not for this session. Documented here so it survives:
- Pipeline tab: kanban by `pipelineStage`, drag-to-reorder triggers PATCH (auto-creates `stage_change` activity)
- Executive Summary tab: weighted pipeline, win rate, days-in-stage, owner load, 12-week sparkline
- Top-bar stats convert from raw counts to weighted figures
- CSV export button calls `/webhook/export/csv`
- Optional: Slack notifications on stage_change (n8n side)

---

## 8. Guardrails

- Don't run the migration for real this session — credentials aren't ready.
- Don't deploy to Vercel — David or Co-work does that.
- Don't build the n8n workflows — that's the next (Co-work) session.
- No TypeScript, Tailwind, React, Vue, or build tools.
- Don't rewrite AI prompts — port verbatim.
- Don't redesign visual style without explicit approval.
- Mock server is throwaway — keep it minimal, don't simulate features the UI doesn't use.
- Soft-delete only.

---

## 9. Open questions to surface to David before going live

1. **Bearer-token provisioning in production:** does Cloudflare Access also inject the bearer header, or does the frontend store it after first auth?
2. **User identity vs. CF Access JWT:** should `X-User` be derived from the CF Access JWT (`Cf-Access-Authenticated-User-Email`) instead of localStorage, once deployed?
3. **Activity-log retention:** unbounded growth — should we cap at N most recent per RFP, or paginate?
4. **CSV export format:** any specific column ordering / labels Mark wants for Monday meetings?
5. **Hunt cache:** keep client-side 180min cache like v6, or move to backend?
