// Push seed.json into the production Google Sheets workbook.
// Idempotent: rows are upserted by `id` (or `email` for the users tab).
//
// Usage:
//   node seed-to-sheets.js --dry-run     # validate + print plan, no writes
//   node seed-to-sheets.js               # actually push
//
// Required env vars (in migrations/.env or shell):
//   GOOGLE_SHEETS_ID
//   GOOGLE_SERVICE_ACCOUNT_JSON   — either a path to the JSON file OR the JSON itself

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const DRY_RUN = process.argv.includes('--dry-run');
const SEED_PATH = path.join(__dirname, 'seed.json');

// ─── headers per tab — MUST match docs/data-model.md ──────────────────────
const SCHEMAS = {
  rfps: {
    key: 'id',
    headers: [
      'id', 'jurisdiction', 'state', 'level', 'type', 'status', 'pipelineStage',
      'deadline', 'estimatedValue', 'winProbability', 'owner', 'description',
      'source', 'sourceUrl', 'rfpDirectUrl', 'riskScore', 'lastVerified',
      'verificationStatus', 'verificationNotes', 'nextSteps', 'addedDate',
      'addedBy', 'searchTerm', 'aiIntel', 'actionPlan', 'draftProposal'
    ]
  },
  activities: {
    key: 'id',
    headers: ['id', 'rfpId', 'timestamp', 'author', 'type', 'content']
  },
  competitors: {
    key: 'id',
    headers: [
      'id', 'name', 'hq', 'threatLevel', 'marketShare', 'contractsWon',
      'revenueEst', 'primarySegment', 'founded', 'employees', 'keyWeakness',
      'technology', 'certifications', 'govAssociates', 'majorContracts',
      'vulnerabilities', 'differentiatorVs', 'verificationStatus',
      'lastVerified', 'aiIntel'
    ],
    jsonFields: ['technology', 'certifications', 'govAssociates', 'majorContracts', 'vulnerabilities', 'differentiatorVs']
  },
  tam_segments: { key: 'name', headers: ['name', 'value', 'pct'] },
  global_rfps: {
    key: 'id',
    headers: ['id', 'country', 'agency', 'title', 'status', 'value', 'deadline', 'description']
  },
  unofficial: {
    key: 'id',
    headers: ['id', 'title', 'source', 'signal', 'state', 'value', 'timeline', 'description']
  },
  users: {
    key: 'email',
    headers: ['email', 'displayName', 'role', 'active']
  }
};

const SEED_TAB_MAP = {
  rfps: 'rfps',
  activities: 'activities',
  competitors: 'competitors',
  tamSegments: 'tam_segments',
  globalRfps: 'global_rfps',
  unofficial: 'unofficial',
  users: 'users'
};

function loadSeed() {
  if (!fs.existsSync(SEED_PATH)) {
    console.error(`[seed-to-sheets] seed.json not found at ${SEED_PATH}. Run extract-seed.js first.`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
}

function rowFor(record, schema) {
  return schema.headers.map(h => {
    let v = record[h];
    if (schema.jsonFields && schema.jsonFields.includes(h)) {
      v = JSON.stringify(v ?? []);
    }
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  });
}

function planSummary(seed) {
  const lines = [];
  for (const [seedKey, tab] of Object.entries(SEED_TAB_MAP)) {
    const rows = seed[seedKey] || [];
    lines.push(`  ${tab.padEnd(14)} ${String(rows.length).padStart(3)} rows`);
  }
  return lines.join('\n');
}

function loadServiceAccount() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON not set');
  // Accept either a path or the JSON itself
  if (raw.trim().startsWith('{')) return JSON.parse(raw);
  if (!fs.existsSync(raw)) throw new Error(`Service account file not found: ${raw}`);
  return JSON.parse(fs.readFileSync(raw, 'utf8'));
}

async function getSheetsClient() {
  const { google } = require('googleapis');
  const credentials = loadServiceAccount();
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets']
  });
  return google.sheets({ version: 'v4', auth: await auth.getClient() });
}

async function ensureTab(sheets, spreadsheetId, tabName, headers) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const exists = (meta.data.sheets || []).some(s => s.properties.title === tabName);
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ addSheet: { properties: { title: tabName } } }] }
    });
    console.log(`  + created tab ${tabName}`);
  }
  // Always overwrite the header row (cheap, ensures column order matches schema)
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `${tabName}!A1`, valueInputOption: 'RAW',
    requestBody: { values: [headers] }
  });
}

async function readKeys(sheets, spreadsheetId, tabName, keyCol) {
  const range = `${tabName}!A2:A`;
  const r = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = r.data.values || [];
  const map = new Map(); // keyValue → 1-based row index in sheet
  rows.forEach((row, i) => { if (row[0]) map.set(String(row[0]), i + 2); });
  return map;
}

async function pushTab(sheets, spreadsheetId, seedKey, records) {
  const tabName = SEED_TAB_MAP[seedKey];
  const schema = SCHEMAS[tabName];
  if (!schema) throw new Error(`No schema for tab ${tabName}`);

  await ensureTab(sheets, spreadsheetId, tabName, schema.headers);
  const existingKeys = await readKeys(sheets, spreadsheetId, tabName, schema.key);

  const updates = []; // existing rows to overwrite
  const appends = []; // brand-new rows
  for (const rec of records) {
    const k = String(rec[schema.key]);
    const row = rowFor(rec, schema);
    if (existingKeys.has(k)) {
      const rowIndex = existingKeys.get(k);
      updates.push({ range: `${tabName}!A${rowIndex}`, values: [row] });
    } else {
      appends.push(row);
    }
  }

  if (updates.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: 'RAW', data: updates }
    });
  }
  if (appends.length) {
    await sheets.spreadsheets.values.append({
      spreadsheetId, range: `${tabName}!A1`, valueInputOption: 'RAW',
      requestBody: { values: appends }
    });
  }
  console.log(`  ${tabName.padEnd(14)} ${updates.length} updated, ${appends.length} appended`);
}

async function main() {
  const seed = loadSeed();
  console.log(`[seed-to-sheets] Loaded seed.json:\n${planSummary(seed)}`);

  if (DRY_RUN) {
    console.log('\n[seed-to-sheets] --dry-run: validating env + schema...');
    if (!process.env.GOOGLE_SHEETS_ID) console.warn('  ⚠ GOOGLE_SHEETS_ID not set');
    if (!process.env.GOOGLE_SERVICE_ACCOUNT_JSON) console.warn('  ⚠ GOOGLE_SERVICE_ACCOUNT_JSON not set');
    // Render one row per tab to confirm the row builder works
    for (const [seedKey, tab] of Object.entries(SEED_TAB_MAP)) {
      const rows = seed[seedKey] || [];
      if (!rows.length) { console.log(`  ${tab}: (empty)`); continue; }
      const sample = rowFor(rows[0], SCHEMAS[tab]);
      console.log(`  ${tab}: ${sample.length} columns OK; sample[0]=${JSON.stringify(sample[0]).slice(0, 60)}`);
    }
    console.log('\n[seed-to-sheets] Dry-run OK. Re-run without --dry-run to push.');
    return;
  }

  const spreadsheetId = process.env.GOOGLE_SHEETS_ID;
  if (!spreadsheetId) { console.error('GOOGLE_SHEETS_ID required'); process.exit(1); }
  const sheets = await getSheetsClient();
  console.log('\n[seed-to-sheets] Pushing to Sheets...');
  for (const seedKey of Object.keys(SEED_TAB_MAP)) {
    const records = seed[seedKey] || [];
    if (!records.length) continue;
    await pushTab(sheets, spreadsheetId, seedKey, records);
  }
  console.log('[seed-to-sheets] Done.');
}

main().catch(e => { console.error('[seed-to-sheets] FAILED:', e); process.exit(1); });
