# Helmi Co × Venatrust Pipeline

## What this is
A multi-user RFP-to-pipeline tracker for Venatrust's BD team. Frontend is a single static HTML file; backend is n8n Cloud Pro with Google Sheets as the DB. Built as a refactor of an original 1,714-line single-file HTML prototype.

## Repo layout
- `frontend/index.html` — thin-client SPA, no framework, no build step
- `frontend/reference/original-v6.html` — read-only reference, the prototype we're refactoring from
- `mock-server/` — Express stub of the n8n API, for local dev only
- `migrations/` — one-shot scripts to seed Google Sheets
- `docs/` — API contract, data model, Co-work handoff notes
- `SPEC.md` — full project spec; treat as source of truth

## Stack rules — do NOT change without asking David
- No frameworks. No React, no Vue, no Tailwind, no TypeScript, no build step.
- Frontend stays a single HTML file. CSS and JS inline, like the original.
- Keep the existing visual design from `original-v6.html`. We're refactoring plumbing, not redesigning.
- Hunt queries and AI system prompts in `original-v6.html` are well-tuned — port them verbatim, don't rewrite.

## Commands
- `cd mock-server && npm install && npm start` — run mock backend on :4000
- Open `frontend/index.html` in browser to test against mock
- `cd migrations && npm install && node seed-to-sheets.js --dry-run` — preview seed migration
- `cd migrations && node seed-to-sheets.js` — run real migration (requires .env)

## Conventions
- Conventional commits: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`
- Commit after every working unit, not at the end of a session
- All env vars documented in `.env.example`
- Webhook URLs go through one constant `BACKEND_URL` in the frontend — never hardcoded inline

## Important rules
- NEVER commit .env files or any API keys
- NEVER put an Anthropic API key in the frontend HTML — that was the original sin we're fixing
- The original HTML at `frontend/reference/original-v6.html` is read-only; don't edit it
- Soft-delete only — DELETE endpoints set `status=ARCHIVED`, never actually remove rows
- The mock server is throwaway — don't over-engineer it; it dies when n8n goes live

## When in doubt
- Check `SPEC.md` for spec details
- Check `docs/api-contract.md` for webhook shapes
- Check `docs/data-model.md` for the schema
- Ask David
