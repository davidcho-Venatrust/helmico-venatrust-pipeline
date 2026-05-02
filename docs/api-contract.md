# API Contract

All endpoints are hosted at `${BACKEND_URL}` — `http://localhost:4000` for the mock server, the n8n base URL in production.

## Common headers

All requests:
```
Authorization: Bearer <WEBHOOK_TOKEN>
X-User: <user-email>
Content-Type: application/json
```

The mock server accepts any non-empty bearer token. n8n will validate against the `WEBHOOK_TOKEN` env var.

## Common response envelope

Success:
```json
{ "ok": true, "data": <payload> }
```

Error:
```json
{ "ok": false, "error": "Human-readable message", "code": "ERR_NOT_FOUND" }
```

HTTP status codes follow standard semantics: 200, 201, 400, 401, 404, 409, 429, 500, 529.

---

## `GET /webhook/pipeline`

Returns everything the frontend needs on first load.

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "rfps": [ { "id": "r_nc_seims_p2", "jurisdiction": "North Carolina", "...": "..." } ],
    "activities": [ { "id": "a_001", "rfpId": "r_nv_voting", "timestamp": "2026-04-15T14:22:00Z", "author": "mark@venatrust.com", "type": "note", "content": "Spoke with NV SoS office..." } ],
    "competitors": [ { "id": "c01", "name": "Dominion Voting Systems", "...": "..." } ],
    "tamSegments": [ { "name": "Voting Systems & Equipment", "value": 245000000, "pct": 37.2 } ],
    "globalRfps": [ { "id": "g01", "country": "United Kingdom", "...": "..." } ],
    "unofficial": [ { "id": "u01", "title": "Texas Election Infrastructure Overhaul", "...": "..." } ],
    "users": [ { "email": "mark@venatrust.com", "displayName": "Mark Cooper", "role": "admin", "active": true } ]
  }
}
```

If the requesting user's role is `bd` (not `admin`), filter `rfps` to those where `owner === X-User` OR `owner === ""`.

---

## `POST /webhook/rfp`

**Request body:**
```json
{
  "jurisdiction": "Maricopa County, AZ",
  "state": "AZ",
  "level": "County",
  "type": "Election Cybersecurity",
  "status": "ACTIVE",
  "pipelineStage": "Lead",
  "deadline": "2026-09-30",
  "estimatedValue": 5000000,
  "winProbability": 25,
  "owner": "mark@venatrust.com",
  "description": "...",
  "source": "Maricopa County",
  "sourceUrl": "https://www.maricopa.gov/2190/Solicitations",
  "rfpDirectUrl": null,
  "riskScore": 75,
  "verificationStatus": "PENDING",
  "verificationNotes": "",
  "nextSteps": "",
  "searchTerm": ""
}
```

**Response 201:**
```json
{
  "ok": true,
  "data": {
    "id": "r_1738267200123",
    "addedDate": "2026-05-01",
    "addedBy": "mark@venatrust.com",
    "...": "all submitted fields echoed"
  }
}
```

Server-generated fields: `id`, `addedDate`, `addedBy`. Server also auto-creates an activity row with `type: "note"`, `content: "RFP created"`.

---

## `PATCH /webhook/rfp/:id`

Partial update. Only provided fields are changed.

**Request body (any subset of editable fields):**
```json
{
  "pipelineStage": "Pursuing",
  "winProbability": 45,
  "owner": "david@helmico.com"
}
```

**Side effects:**
- If `pipelineStage` changed, server creates an activity: `{ type: "stage_change", content: "Qualified → Pursuing" }`
- If `status` changed, server creates an activity: `{ type: "status_change", content: "PLANNING → ACTIVE" }`

**Response 200:** the full updated RFP record.

---

## `DELETE /webhook/rfp/:id`

Soft delete. Sets `status: "ARCHIVED"`. Does NOT remove the row.

**Response 200:**
```json
{ "ok": true, "data": { "id": "r_nc_seims_p2", "status": "ARCHIVED" } }
```

---

## `POST /webhook/rfp/:id/activity`

**Request body:**
```json
{
  "type": "call",
  "content": "30-min intro call with NC SBE procurement officer. Confirmed Phase 2 RFP planned for Q4 2026."
}
```

`type ∈ {note, call, meeting, email}`. The two `*_change` types are server-only.

**Response 201:**
```json
{
  "ok": true,
  "data": {
    "id": "a_1738267900456",
    "rfpId": "r_nc_seims_p2",
    "timestamp": "2026-05-01T19:18:20Z",
    "author": "mark@venatrust.com",
    "type": "call",
    "content": "..."
  }
}
```

---

## `POST /webhook/hunt`

No request body needed. Triggers the 5-query hunt flow.

**Response 200:** array of opportunities with the same shape the v6 prototype expected.
```json
{
  "ok": true,
  "data": {
    "results": [
      {
        "title": "Election Infrastructure Cybersecurity Services",
        "agency": "State of Ohio Secretary of State",
        "state": "OH",
        "level": "State",
        "type": "RFP",
        "deadline": "2026-08-15",
        "estimatedValue": 3500000,
        "solicitationNumber": "OH-2026-ELEC-042",
        "summary": "Two-sentence summary...",
        "pdfUrl": "https://procure.ohio.gov/.../rfp.pdf",
        "sourceUrl": "https://procure.ohio.gov/..."
      }
    ],
    "queryStatuses": [
      { "id": "q1", "label": "SAM.gov Federal RFPs", "status": "done", "count": 3 },
      { "id": "q2", "label": "Swing State RFPs", "status": "done", "count": 5 }
    ],
    "rawResultCount": 12,
    "deduplicatedCount": 8,
    "filteredOutCount": 0
  }
}
```

Backend filters past-deadline results before returning.

---

## `POST /webhook/verify/:id`

No body. Triggers AI verification with web search.

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "rfpId": "r_nv_voting",
    "verificationStatus": "VERIFIED",
    "lastVerified": "2026-05-01",
    "aiIntel": "1. CURRENT STATUS: ACTIVE\n2. Updated deadline: ...\n3. Key findings: ...\n4. Recommended next steps: ..."
  }
}
```

Server also writes the result back to the `rfps` row.

---

## `POST /webhook/strategy/:id`

No body. Generates pursuit strategy.

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "rfpId": "r_nv_voting",
    "actionPlan": "1. WIN PROBABILITY: 65%\n2. PRIORITY: HIGH\n3. WIN THEMES: ..."
  }
}
```

---

## `POST /webhook/proposal/:id`

No body. Drafts proposal framework.

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "rfpId": "r_nv_voting",
    "draftProposal": "## EXECUTIVE SUMMARY\n...\n## TECHNICAL APPROACH\n...\n[HUMAN INPUT NEEDED] team bios..."
  }
}
```

The proposal text uses `[HUMAN INPUT NEEDED]` and `[ASSUMPTION]` markers — frontend renders these as styled chips.

---

## `POST /webhook/competitor/:id/verify`

No body.

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "competitorId": "c01",
    "verificationStatus": "VERIFIED",
    "lastVerified": "2026-05-01",
    "aiIntel": "Recent news: ..."
  }
}
```

---

## `GET /webhook/kpis`

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "weightedPipeline": 145000000,
    "weightedPipelineByStage": {
      "Lead": 12000000,
      "Qualified": 35000000,
      "Pursuing": 60000000,
      "Proposal Drafted": 25000000,
      "Submitted": 13000000
    },
    "winRate": 0.42,
    "daysInStage": [
      { "rfpId": "r_nv_voting", "jurisdiction": "Nevada", "stage": "Pursuing", "days": 14 },
      { "rfpId": "r_fulton_sec", "jurisdiction": "Fulton County, GA", "stage": "Submitted", "days": 7 }
    ],
    "ownerLoad": {
      "mark@venatrust.com": 8,
      "david@helmico.com": 3
    },
    "sparkline": [120000000, 125000000, 132000000, 140000000, 145000000]
  }
}
```

`sparkline` is the trailing 12 weekly snapshots of `weightedPipeline`. n8n maintains a `kpi_snapshots` tab with one row per week.

---

## `POST /webhook/export/csv`

**Request body (optional filters):**
```json
{ "stages": ["Pursuing", "Proposal Drafted", "Submitted"] }
```

**Response 200:**
```json
{
  "ok": true,
  "data": {
    "url": "https://drive.google.com/uc?export=download&id=...",
    "expiresAt": "2026-05-01T20:18:20Z",
    "rowCount": 12
  }
}
```

n8n generates the CSV and uploads it to a Drive folder; URL is short-lived.

---

## `GET /webhook/pdf-proxy?url=<encoded-url>`

CORS-safe passthrough. Replaces `corsproxy.io` from the v6 prototype.

**Response 200:** raw PDF bytes with `Content-Type: application/pdf` and permissive CORS headers.

The frontend uses this URL when rendering PDFs via pdf.js.

---

## Mock-server behaviour

The mock server returns plausibly-shaped data without calling Anthropic:
- Hunt: returns 3 fake opportunities after a 1.5s delay
- Verify: returns a canned "1. CURRENT STATUS: ACTIVE..." after 1.5s
- Strategy: returns a canned "1. WIN PROBABILITY: 65%..." after 1.5s
- Proposal: returns a canned proposal framework with `[HUMAN INPUT NEEDED]` markers after 1.5s
- Competitor verify: canned response after 1.5s

Mock-server in-memory store resets on every restart. To persist between restarts, edit `mock-server/seed.json` directly.
