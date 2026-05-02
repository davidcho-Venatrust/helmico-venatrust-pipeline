// Mock backend for local frontend dev. Throwaway — n8n Cloud Pro replaces this in production.
// In-memory store; resets on every restart. Edit seed.json to change starting state.

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 4000;
const SEED_PATH = path.join(__dirname, 'seed.json');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ─── store ────────────────────────────────────────────────────────────────
let store = {
  rfps: [],
  activities: [],
  competitors: [],
  tamSegments: [],
  globalRfps: [],
  unofficial: [],
  users: [
    { email: 'mark@venatrust.com', displayName: 'Mark Cooper', role: 'admin', active: true },
    { email: 'david@helmico.com', displayName: 'David Cho', role: 'admin', active: true }
  ]
};

function loadSeed() {
  if (!fs.existsSync(SEED_PATH)) {
    console.warn(`[mock] no seed.json at ${SEED_PATH} — starting empty. Run migrations/extract-seed.js first.`);
    return;
  }
  try {
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
    store.rfps = (seed.rfps || []).map(normalizeRfp);
    store.competitors = seed.competitors || [];
    store.tamSegments = seed.tamSegments || [];
    store.globalRfps = seed.globalRfps || [];
    store.unofficial = seed.unofficial || [];
    if (seed.users) store.users = seed.users;
    console.log(`[mock] loaded ${store.rfps.length} RFPs, ${store.competitors.length} competitors`);
  } catch (e) {
    console.error('[mock] failed to load seed.json:', e.message);
  }
}

function normalizeRfp(r) {
  return {
    id: r.id,
    jurisdiction: r.jurisdiction,
    state: r.state,
    level: r.level,
    type: r.type,
    status: r.status || 'PLANNING',
    pipelineStage: r.pipelineStage || 'Lead',
    deadline: r.deadline ?? null,
    estimatedValue: r.estimatedValue ?? null,
    winProbability: r.winProbability ?? defaultWinProb(r.pipelineStage || 'Lead'),
    owner: r.owner || '',
    description: r.description || '',
    source: r.source || '',
    sourceUrl: r.sourceUrl || '',
    rfpDirectUrl: r.rfpDirectUrl ?? null,
    riskScore: r.riskScore ?? 50,
    lastVerified: r.lastVerified ?? null,
    verificationStatus: r.verificationStatus || 'PENDING',
    verificationNotes: r.verificationNotes || '',
    nextSteps: r.nextSteps || '',
    addedDate: r.addedDate || new Date().toISOString().slice(0, 10),
    addedBy: r.addedBy || 'seed',
    searchTerm: r.searchTerm || '',
    aiIntel: r.aiIntel || '',
    actionPlan: r.actionPlan || '',
    draftProposal: r.draftProposal || ''
  };
}

const STAGE_DEFAULTS = {
  'Lead': 10, 'Qualified': 25, 'Pursuing': 40, 'Proposal Drafted': 55,
  'Submitted': 65, 'Awarded': 100, 'Lost': 0, 'No-Bid': 0
};
function defaultWinProb(stage) { return STAGE_DEFAULTS[stage] ?? 10; }

// ─── auth middleware ──────────────────────────────────────────────────────
app.use((req, res, next) => {
  // Pre-flight CORS handled by cors() above
  if (req.method === 'OPTIONS') return next();
  // Health check + pdf-proxy bypass auth for browser-direct loads
  if (req.path === '/health' || req.path === '/webhook/pdf-proxy') return next();
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ') || auth.length < 8) {
    return res.status(401).json({ ok: false, error: 'Missing or invalid Authorization header', code: 'ERR_AUTH' });
  }
  const user = req.headers['x-user'];
  if (!user) {
    return res.status(401).json({ ok: false, error: 'Missing X-User header', code: 'ERR_USER' });
  }
  req.userEmail = user;
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${req.method} ${req.path} (${user})`);
  next();
});

// ─── helpers ──────────────────────────────────────────────────────────────
const ok = (data) => ({ ok: true, data });
const err = (code, msg, http = 400) => ({ http, body: { ok: false, error: msg, code } });
const newId = (prefix) => `${prefix}_${Date.now()}${Math.floor(Math.random() * 1000)}`;
const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function logActivity(rfpId, author, type, content) {
  const a = { id: newId('a'), rfpId, timestamp: now(), author, type, content };
  store.activities.push(a);
  return a;
}

// ─── routes ───────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ ok: true, ts: now() }));

app.get('/webhook/pipeline', (req, res) => {
  const me = store.users.find(u => u.email === req.userEmail);
  let rfps = store.rfps;
  if (me && me.role === 'bd') {
    rfps = rfps.filter(r => r.owner === req.userEmail || !r.owner);
  }
  res.json(ok({
    rfps,
    activities: store.activities,
    competitors: store.competitors,
    tamSegments: store.tamSegments,
    globalRfps: store.globalRfps,
    unofficial: store.unofficial,
    users: store.users
  }));
});

app.post('/webhook/rfp', (req, res) => {
  const body = req.body || {};
  if (!body.jurisdiction || !body.state || !body.level || !body.type || !body.source) {
    return res.status(400).json({ ok: false, error: 'Missing required fields', code: 'ERR_VALIDATION' });
  }
  const rfp = normalizeRfp({
    ...body,
    id: newId('r'),
    addedDate: today(),
    addedBy: req.userEmail
  });
  store.rfps.push(rfp);
  logActivity(rfp.id, req.userEmail, 'note', 'RFP created');
  res.status(201).json(ok(rfp));
});

app.patch('/webhook/rfp/:id', (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  const body = req.body || {};
  const oldStage = rfp.pipelineStage;
  const oldStatus = rfp.status;
  const editable = [
    'jurisdiction', 'state', 'level', 'type', 'status', 'pipelineStage', 'deadline',
    'estimatedValue', 'winProbability', 'owner', 'description', 'source', 'sourceUrl',
    'rfpDirectUrl', 'riskScore', 'verificationNotes', 'nextSteps', 'searchTerm'
  ];
  for (const k of editable) {
    if (k in body) rfp[k] = body[k];
  }
  if (body.pipelineStage && body.pipelineStage !== oldStage) {
    logActivity(rfp.id, '', 'stage_change', `${oldStage} → ${body.pipelineStage}`);
  }
  if (body.status && body.status !== oldStatus) {
    logActivity(rfp.id, '', 'status_change', `${oldStatus} → ${body.status}`);
  }
  res.json(ok(rfp));
});

app.delete('/webhook/rfp/:id', (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  const oldStatus = rfp.status;
  rfp.status = 'ARCHIVED';
  logActivity(rfp.id, req.userEmail, 'status_change', `${oldStatus} → ARCHIVED`);
  res.json(ok({ id: rfp.id, status: rfp.status }));
});

app.post('/webhook/rfp/:id/activity', (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  const { type, content } = req.body || {};
  if (!['note', 'call', 'meeting', 'email'].includes(type)) {
    return res.status(400).json({ ok: false, error: 'Invalid activity type', code: 'ERR_VALIDATION' });
  }
  if (!content) return res.status(400).json({ ok: false, error: 'Missing content', code: 'ERR_VALIDATION' });
  const a = logActivity(rfp.id, req.userEmail, type, content);
  res.status(201).json(ok(a));
});

app.post('/webhook/hunt', async (req, res) => {
  await sleep(1500);
  const queryStatuses = [
    { id: 'q1', label: 'SAM.gov Federal RFPs', status: 'done', count: 1 },
    { id: 'q2', label: 'Swing State RFPs', status: 'done', count: 2 },
    { id: 'q3', label: 'Election Tech + Cybersecurity', status: 'done', count: 0 },
    { id: 'q4', label: 'BidNet + Procurement Portals', status: 'done', count: 0 },
    { id: 'q5', label: 'Pre-solicitations + RFIs + Grants', status: 'done', count: 0 }
  ];
  const results = [
    {
      title: '[MOCK] Election Infrastructure Cybersecurity Services',
      agency: 'State of Ohio Secretary of State',
      state: 'OH', level: 'State', type: 'RFP',
      deadline: futureDate(90), estimatedValue: 3500000,
      solicitationNumber: 'OH-2026-ELEC-042',
      summary: 'Two-year contract for ongoing cybersecurity monitoring of election infrastructure, including endpoint detection, threat intel, and incident response.',
      pdfUrl: null, sourceUrl: 'https://procure.ohio.gov/'
    },
    {
      title: '[MOCK] Statewide Voter Registration Modernization',
      agency: 'Pennsylvania Department of State',
      state: 'PA', level: 'State', type: 'RFP',
      deadline: futureDate(120), estimatedValue: 18000000,
      solicitationNumber: 'PA-DOS-VR-2026-07',
      summary: 'Replacement of legacy SURE system. Modern cloud-native architecture, voter trust features, audit-ready logging.',
      pdfUrl: null, sourceUrl: 'https://www.emarketplace.state.pa.us/'
    },
    {
      title: '[MOCK] Risk-Limiting Audit Software',
      agency: 'King County, WA',
      state: 'WA', level: 'County', type: 'RFP',
      deadline: futureDate(45), estimatedValue: 1800000,
      solicitationNumber: 'KC-2026-AUDIT',
      summary: 'Risk-limiting audit software for county elections. Open-source preferred. Onboarding/training included.',
      pdfUrl: null, sourceUrl: 'https://kingcounty.gov/'
    }
  ];
  res.json(ok({ results, queryStatuses, rawResultCount: 3, deduplicatedCount: 3, filteredOutCount: 0 }));
});

function futureDate(days) {
  const d = new Date(); d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

app.post('/webhook/verify/:id', async (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  await sleep(1500);
  const aiIntel = `[MOCK VERIFICATION]
1. CURRENT STATUS: ACTIVE — confirmed via portal scrape ${today()}.
2. UPDATED DEADLINE: ${rfp.deadline || 'unchanged'}
3. KEY FINDINGS:
   - Solicitation still open; no amendment posted.
   - Two pre-bid Q&A rounds completed.
   - Incumbent vendor ES&S submitted RFI response per public records.
4. RECOMMENDED NEXT STEPS:
   - Schedule call with procurement contact this week.
   - Pull latest amendments from portal.
   - Begin capability statement tailored to election-integrity differentiators.`;
  rfp.verificationStatus = 'VERIFIED';
  rfp.lastVerified = today();
  rfp.aiIntel = aiIntel;
  res.json(ok({ rfpId: rfp.id, verificationStatus: rfp.verificationStatus, lastVerified: rfp.lastVerified, aiIntel }));
});

app.post('/webhook/strategy/:id', async (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  await sleep(1500);
  const actionPlan = `[MOCK STRATEGY]
1. WIN PROBABILITY: 55%
2. PRIORITY: HIGH
3. WIN THEMES:
   - Voter trust as a first-class architectural property, not a marketing layer.
   - Open auditability — every ballot, every step, verifiable.
   - Lower TCO than incumbent through modern cloud-native platform.
4. DIFFERENTIATORS vs Dominion / ES&S / Hart:
   - Transparency by default; no proprietary black boxes.
   - Built-in risk-limiting audit support.
   - Smaller, more responsive vendor — direct line to engineering.
5. KEY RISKS:
   - Incumbent relationship with state SoS office.
   - Mitigation: third-party reference letters from peer states + on-site demo at SoS office.
6. APPROACH:
   - Target the procurement officer with a capability brief in week 1.
   - Hold a half-day deep-dive with technical evaluators in week 3.
7. IMMEDIATE ACTIONS (next 30 days):
   - Confirm pre-bid registration.
   - Pull all amendments.
   - Draft capability statement and circulate internally for review.
   - Schedule procurement-officer intro call.
8. VOTER TRUST ANGLE:
   - This jurisdiction publicly committed to election-integrity reforms post-2020. Venatrust's transparency-first design directly answers that mandate.`;
  rfp.actionPlan = actionPlan;
  res.json(ok({ rfpId: rfp.id, actionPlan }));
});

app.post('/webhook/proposal/:id', async (req, res) => {
  const rfp = store.rfps.find(r => r.id === req.params.id);
  if (!rfp) return res.status(404).json({ ok: false, error: 'RFP not found', code: 'ERR_NOT_FOUND' });
  await sleep(1500);
  const draftProposal = `[MOCK PROPOSAL DRAFT]

## 1. EXECUTIVE SUMMARY
Venatrust proposes to deliver a transparent, auditable election-management platform for ${rfp.jurisdiction}. Our solution addresses voter trust as a first-class architectural property rather than a post-hoc add-on. [ASSUMPTION] Scope aligns with ${rfp.type} as described in the solicitation.

## 2. UNDERSTANDING OF REQUIREMENTS
${rfp.description || '[HUMAN INPUT NEEDED] Concrete restatement of requirements.'}

## 3. TECHNICAL APPROACH
Cloud-native architecture, open APIs, FedRAMP-aligned controls. End-to-end audit trail.

## 4. VOTER TRUST & ELECTION INTEGRITY FEATURES
Public verification dashboard, RLA support, tamper-evident logging.

## 5. IMPLEMENTATION TIMELINE
[ASSUMPTION] 12-month implementation with 6-month parallel-run period.

## 6. TEAM & QUALIFICATIONS
[HUMAN INPUT NEEDED] Bios for project manager, technical lead, election-domain SME.

## 7. PRICING FRAMEWORK
[HUMAN INPUT NEEDED] Pricing aligned to ${rfp.estimatedValue ? '$' + rfp.estimatedValue.toLocaleString() : 'budget envelope'}.

## 8. PAST PERFORMANCE
[HUMAN INPUT NEEDED] References from peer jurisdictions.

## 9. KEY DIFFERENTIATORS
- Transparent, auditable architecture
- Built-in voter-trust features
- Faster decision-making vs incumbents

## 10. RISK MITIGATION
Phased rollout, parallel-run period, third-party security audit prior to go-live.`;
  rfp.draftProposal = draftProposal;
  res.json(ok({ rfpId: rfp.id, draftProposal }));
});

app.post('/webhook/competitor/:id/verify', async (req, res) => {
  const c = store.competitors.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ ok: false, error: 'Competitor not found', code: 'ERR_NOT_FOUND' });
  await sleep(1500);
  const aiIntel = `[MOCK COMPETITOR VERIFY]
- Recent contract activity: 1 win in past 90 days (county-scale).
- Leadership: no changes detected.
- Product: new firmware version released ${today()}.
- Regulatory: no new issues.
- Strategic moves: filed trademark for new product line.
- Venatrust angle: emphasize transparency vs ${c.name}'s proprietary stack — their ${c.keyWeakness || 'public trust deficit'} is a wedge.`;
  c.aiIntel = aiIntel;
  c.verificationStatus = 'VERIFIED';
  c.lastVerified = today();
  res.json(ok({ competitorId: c.id, verificationStatus: c.verificationStatus, lastVerified: c.lastVerified, aiIntel }));
});

app.get('/webhook/kpis', (req, res) => {
  const nonTerminal = store.rfps.filter(r => !['Awarded', 'Lost', 'No-Bid'].includes(r.pipelineStage) && r.status !== 'ARCHIVED');
  const weightedPipeline = nonTerminal.reduce((s, r) => s + (r.estimatedValue || 0) * (r.winProbability || 0) / 100, 0);
  const byStage = {};
  for (const r of nonTerminal) {
    byStage[r.pipelineStage] = (byStage[r.pipelineStage] || 0) + (r.estimatedValue || 0) * (r.winProbability || 0) / 100;
  }
  const won = store.rfps.filter(r => r.pipelineStage === 'Awarded').length;
  const lost = store.rfps.filter(r => r.pipelineStage === 'Lost').length;
  const winRate = (won + lost) > 0 ? won / (won + lost) : 0;
  const ownerLoad = {};
  for (const r of nonTerminal) {
    if (!r.owner) continue;
    ownerLoad[r.owner] = (ownerLoad[r.owner] || 0) + 1;
  }
  res.json(ok({
    weightedPipeline, weightedPipelineByStage: byStage, winRate,
    daysInStage: [], ownerLoad, sparkline: [weightedPipeline]
  }));
});

app.post('/webhook/export/csv', (req, res) => {
  res.json(ok({
    url: 'https://example.com/mock-export.csv',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    rowCount: store.rfps.length,
    note: 'Mock server does not actually generate a CSV. n8n will.'
  }));
});

app.get('/webhook/pdf-proxy', async (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).json({ ok: false, error: 'Missing url query param' });
  try {
    const r = await fetch(url);
    if (!r.ok) return res.status(r.status).send(`Upstream error: ${r.status}`);
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/pdf');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const buf = Buffer.from(await r.arrayBuffer());
    res.send(buf);
  } catch (e) {
    res.status(502).json({ ok: false, error: 'Proxy fetch failed: ' + e.message });
  }
});

app.use((req, res) => res.status(404).json({ ok: false, error: 'Not found', code: 'ERR_NOT_FOUND' }));

loadSeed();
app.listen(PORT, () => console.log(`[mock] listening on http://localhost:${PORT}`));
