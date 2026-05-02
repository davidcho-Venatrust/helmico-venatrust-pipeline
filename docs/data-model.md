# Data Model — Google Sheets

The pipeline DB lives in a single Google Sheets workbook. Each tab below is one entity. Column headers must match exactly — n8n workflows index by header name.

## Workbook conventions

- First row of every tab is the header. Frozen at row 1.
- Empty cells are interpreted as `null` (not empty string), with two exceptions:
  - String fields that explicitly default to `""` (e.g., `description`, `nextSteps`)
  - Boolean fields (`active` in `users`) — must be literal `TRUE`/`FALSE`
- All timestamps are ISO 8601 in UTC: `2026-05-01T19:18:20Z`
- All dates (no time) are ISO 8601: `2026-05-01`
- Quarter dates are `YYYY-QN`, e.g., `2026-Q3`
- IDs follow `<prefix>_<slug-or-timestamp>`:
  - `r_` for RFPs
  - `a_` for activities
  - `c` (no underscore — preserves v6 ids: `c01`, `c02`, …) for competitors
  - `g` for global RFPs (`g01`, …)
  - `u` for unofficial prospects (`u01`, …)

---

## Tab `rfps`

Header row (in this exact order):

```
id | jurisdiction | state | level | type | status | pipelineStage | deadline | estimatedValue | winProbability | owner | description | source | sourceUrl | rfpDirectUrl | riskScore | lastVerified | verificationStatus | verificationNotes | nextSteps | addedDate | addedBy | searchTerm | aiIntel | actionPlan | draftProposal
```

### Example row
```
r_nc_seims_p2 | North Carolina | NC | State | EMS Full Replacement | MONITORING | Lead | 2026-Q4 | 45000000 | 10 | mark@venatrust.com | North Carolina State Board of Elections seeking complete replacement... | NC SBE | https://www.ncsbe.gov/rfp |  | 82 | 2026-03-24 | VERIFIED | Phase 2 expected late 2026 | Monitor NC SBE for Phase 2 RFP release | 2026-03-09 | mark@venatrust.com | north carolina election management |  |  | 
```

### Field constraints

| Field                | Required | Default     | Validation                                          |
|----------------------|----------|-------------|-----------------------------------------------------|
| `id`                 | yes      | server-gen  | unique; matches `^r_[a-z0-9_]+$`                    |
| `jurisdiction`       | yes      |             | non-empty                                           |
| `state`              | yes      |             | 2 uppercase letters; `DC` for federal               |
| `level`              | yes      |             | one of `Federal`, `State`, `County`, `City`         |
| `type`               | yes      |             | free text                                           |
| `status`             | yes      | `PLANNING`  | one of `ACTIVE`, `CRITICAL`, `PLANNING`, `MONITORING`, `AWARDED`, `CLOSED`, `ARCHIVED` |
| `pipelineStage`      | yes      | `Lead`      | one of `Lead`, `Qualified`, `Pursuing`, `Proposal Drafted`, `Submitted`, `Awarded`, `Lost`, `No-Bid` |
| `deadline`           | no       | null        | ISO date OR quarter OR null                         |
| `estimatedValue`     | no       | null        | non-negative integer                                |
| `winProbability`     | yes      | per-stage default (see SPEC §6) | integer 0–100             |
| `owner`              | no       | `""`        | email format if set                                 |
| `description`        | no       | `""`        | free text                                           |
| `source`             | yes      |             | free text                                           |
| `sourceUrl`          | no       | `""`        | URL                                                 |
| `rfpDirectUrl`       | no       | null        | URL or null                                         |
| `riskScore`          | no       | 50          | integer 0–100                                       |
| `lastVerified`       | no       | null        | ISO date or null                                    |
| `verificationStatus` | yes      | `PENDING`   | one of `PENDING`, `VERIFIED`, `FAILED`              |
| `verificationNotes`  | no       | `""`        | free text                                           |
| `nextSteps`          | no       | `""`        | free text                                           |
| `addedDate`          | yes      | server-gen  | ISO date                                            |
| `addedBy`            | yes      | server-gen  | email                                               |
| `searchTerm`         | no       | `""`        | free text                                           |
| `aiIntel`            | no       | `""`        | free text                                           |
| `actionPlan`         | no       | `""`        | free text                                           |
| `draftProposal`      | no       | `""`        | free text                                           |

---

## Tab `activities`

```
id | rfpId | timestamp | author | type | content
```

### Example rows
```
a_1738267100001 | r_nv_voting | 2026-04-22T15:30:00Z | mark@venatrust.com | note | Reviewed RFP requirements. Need to confirm SOC 2 Type II is acceptable.
a_1738267100002 | r_nv_voting | 2026-04-25T10:00:00Z | mark@venatrust.com | call | 30 min with Clark County election division. They want a demo by 5/15.
a_1738267100003 | r_nv_voting | 2026-04-28T09:15:00Z |  | stage_change | Qualified → Pursuing
```

### Field constraints

| Field       | Required | Notes                                                                              |
|-------------|----------|------------------------------------------------------------------------------------|
| `id`        | yes      | unique, `a_<timestamp-ms>`                                                         |
| `rfpId`     | yes      | must reference an existing row in `rfps`                                           |
| `timestamp` | yes      | ISO 8601 UTC                                                                       |
| `author`    | varies   | email of user who logged it; empty for server-generated `stage_change` / `status_change` |
| `type`      | yes      | `note` \| `call` \| `meeting` \| `email` \| `stage_change` \| `status_change`      |
| `content`   | yes      | free text. For `stage_change`: `"<old> → <new>"`                                   |

---

## Tab `competitors`

Headers — preserves the v6 schema verbatim. List/object fields are stored as JSON strings.

```
id | name | hq | threatLevel | marketShare | contractsWon | revenueEst | primarySegment | founded | employees | keyWeakness | technology | certifications | govAssociates | majorContracts | vulnerabilities | differentiatorVs | verificationStatus | lastVerified | aiIntel
```

### Example row
```
c01 | Dominion Voting Systems | Denver, CO | CRITICAL | 38 | 1200 | 220000000 | Voting Systems & Tabulators | 2003 | ~350 | Public trust deficit post-2020... | ["ImageCast X BMD","ImageCast Central","ImageCast Evolution","Democracy Suite EMS"] | ["EAC Certified","VSTL Tested"] | [{"name":"John Poulos","role":"CEO"}] | [{"jurisdiction":"Georgia","value":"$107M","year":2019,"expiry":"2028","status":"ACTIVE"}] | ["Massive public trust issues","..."] | ["Venatrust offers full transparency architecture","..."] | PENDING |  | 
```

`threatLevel ∈ {CRITICAL, HIGH, MEDIUM, LOW}`.

JSON-encoded fields: `technology`, `certifications`, `govAssociates`, `majorContracts`, `vulnerabilities`, `differentiatorVs`. The migration script and n8n must `JSON.parse` on read and `JSON.stringify` on write.

---

## Tab `tam_segments`

```
name | value | pct
```

### Example
```
Voting Systems & Equipment | 245000000 | 37.2
Voter Registration Systems | 165000000 | 25.1
```

Static seed; no edits expected from the UI in Phase 2.

---

## Tab `global_rfps`

```
id | country | agency | title | status | value | deadline | description
```

### Example
```
g01 | United Kingdom | UK Cabinet Office | Electoral Registration Digital Infrastructure | PLANNING | 28000000 | 2026-Q4 | UK modernization of electoral registration systems...
```

`status` follows the same enum as `rfps.status`.

---

## Tab `unofficial`

```
id | title | source | signal | state | value | timeline | description
```

### Example
```
u01 | Texas Election Infrastructure Overhaul | Legislative budget allocation — HB 2847 | Budget | TX | 80000000 | 2027 | Texas legislature has allocated $80M...
```

`signal ∈ {Budget, Conference, FOIA, News, Audit}` (matches v6).

---

## Tab `users`

```
email | displayName | role | active
```

### Example seed
```
mark@venatrust.com | Mark Cooper | admin | TRUE
david@helmico.com | David Cho | admin | TRUE
jason@venatrust.com | Jason [TBD] | bd | FALSE
charlie@venatrust.com | Charlie [TBD] | bd | FALSE
```

`role ∈ {admin, bd, viewer}`:
- `admin` — sees all RFPs, can edit anything
- `bd` — sees only RFPs where `owner === their email` or `owner === ""`
- `viewer` — read-only

`active = FALSE` hides the user from the picker; useful for offboarding without deleting history.

---

## Tab `kpi_snapshots` (Phase 3)

Auto-populated weekly by n8n cron.

```
weekStart | weightedPipeline | rfpCount | wonInWeek | lostInWeek
```

### Example
```
2026-04-21 | 142000000 | 22 | 0 | 1
2026-04-28 | 145000000 | 24 | 1 | 0
```

Used to compute the 12-week sparkline in `/webhook/kpis`.
