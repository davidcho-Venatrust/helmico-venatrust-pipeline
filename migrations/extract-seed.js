// Parse seed constants out of frontend/reference/original-v6.html and emit seed.json.
// Used by mock-server (loads on startup) and seed-to-sheets.js (pushes to Sheets).
//
// Usage:  node extract-seed.js
// Output: ./seed.json AND ../mock-server/seed.json

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML_PATH = path.join(__dirname, '..', 'frontend', 'reference', 'original-v6.html');
const OUT_THIS = path.join(__dirname, 'seed.json');
const OUT_MOCK = path.join(__dirname, '..', 'mock-server', 'seed.json');

if (!fs.existsSync(HTML_PATH)) {
  console.error(`[extract-seed] missing ${HTML_PATH}`);
  process.exit(1);
}

const html = fs.readFileSync(HTML_PATH, 'utf8');

// Each constant is `const NAME = [ ... ];` followed by a newline. We grab the
// array body via a balanced-bracket scan starting at the first `[` after the name.
function extractArray(name) {
  const re = new RegExp(`const\\s+${name}\\s*=\\s*\\[`);
  const m = html.match(re);
  if (!m) throw new Error(`Could not find ${name} in HTML`);
  const start = html.indexOf('[', m.index);
  let depth = 0, end = -1, inStr = false, strCh = '';
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === strCh) inStr = false;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { inStr = true; strCh = c; continue; }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) throw new Error(`Unbalanced brackets for ${name}`);
  const body = html.substring(start, end + 1);
  // Evaluate as JS literal (the prototype uses unquoted keys).
  return vm.runInNewContext('(' + body + ')', {});
}

const RFP_SEED = extractArray('RFP_SEED');
const COMP_SEED = extractArray('COMP_SEED');
const TAM_SEGMENTS = extractArray('TAM_SEGMENTS');
const GLOBAL_SEED = extractArray('GLOBAL_SEED');
const UNOFFICIAL_SEED = extractArray('UNOFFICIAL_SEED');

// New-schema fields the v6 prototype didn't have. Apply sensible defaults.
const STAGE_FOR_STATUS = {
  ACTIVE: 'Pursuing', CRITICAL: 'Pursuing', PLANNING: 'Qualified',
  MONITORING: 'Lead', AWARDED: 'Awarded', CLOSED: 'Lost'
};
const PROB_FOR_STAGE = {
  Lead: 10, Qualified: 25, Pursuing: 40, 'Proposal Drafted': 55,
  Submitted: 65, Awarded: 100, Lost: 0, 'No-Bid': 0
};

const rfps = RFP_SEED.map(r => {
  const stage = STAGE_FOR_STATUS[r.status] || 'Lead';
  return {
    id: r.id,
    jurisdiction: r.jurisdiction,
    state: r.state,
    level: r.level,
    type: r.type,
    status: r.status,
    pipelineStage: stage,
    deadline: r.deadline ?? null,
    estimatedValue: r.estimatedValue ?? null,
    winProbability: PROB_FOR_STAGE[stage],
    owner: '',
    description: r.description || '',
    source: r.source || '',
    sourceUrl: r.sourceUrl || '',
    rfpDirectUrl: r.rfpDirectUrl ?? null,
    riskScore: r.riskScore ?? 50,
    lastVerified: r.lastVerified ?? null,
    verificationStatus: r.verificationStatus || 'PENDING',
    verificationNotes: r.verificationNotes || '',
    nextSteps: r.nextSteps || '',
    addedDate: r.addedDate || '2026-03-09',
    addedBy: 'seed',
    searchTerm: r.searchTerm || '',
    aiIntel: r.aiIntel || '',
    actionPlan: r.actionPlan || '',
    draftProposal: r.draftProposal || ''
  };
});

const competitors = COMP_SEED.map(c => ({
  id: c.id,
  name: c.name,
  hq: c.hq,
  threatLevel: c.threatLevel,
  marketShare: c.marketShare,
  contractsWon: c.contractsWon,
  revenueEst: c.revenueEst,
  primarySegment: c.primarySegment,
  founded: c.founded,
  employees: c.employees,
  keyWeakness: c.keyWeakness,
  technology: c.technology || [],
  certifications: c.certifications || [],
  govAssociates: c.govAssociates || [],
  majorContracts: c.majorContracts || [],
  vulnerabilities: c.vulnerabilities || [],
  differentiatorVs: c.differentiatorVs || [],
  verificationStatus: c.verificationStatus || 'PENDING',
  lastVerified: c.lastVerified ?? null,
  aiIntel: c.aiIntel || ''
}));

const users = [
  { email: 'mark@venatrust.com', displayName: 'Mark Cooper', role: 'admin', active: true },
  { email: 'david@helmico.com', displayName: 'David Cho', role: 'admin', active: true }
];

const seed = {
  rfps,
  activities: [],
  competitors,
  tamSegments: TAM_SEGMENTS,
  globalRfps: GLOBAL_SEED,
  unofficial: UNOFFICIAL_SEED,
  users
};

fs.writeFileSync(OUT_THIS, JSON.stringify(seed, null, 2));
fs.writeFileSync(OUT_MOCK, JSON.stringify(seed, null, 2));
console.log(`[extract-seed] wrote ${rfps.length} RFPs, ${competitors.length} competitors, ${TAM_SEGMENTS.length} TAM segments, ${GLOBAL_SEED.length} global, ${UNOFFICIAL_SEED.length} unofficial → seed.json (×2)`);
