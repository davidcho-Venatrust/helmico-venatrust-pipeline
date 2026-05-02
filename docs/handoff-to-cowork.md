# Handoff to Co-work

> **Status:** STUB. This document is filled in at the end of Phase 2, after the frontend + mock server are working end-to-end. The stub is here so the file path is stable.

## What Co-work needs to do (preview)

1. Stand up n8n Cloud Pro workflows matching `docs/api-contract.md`
2. Provision the Google Sheets workbook from `docs/data-model.md`
3. Run `migrations/seed-to-sheets.js` with real credentials
4. Swap `BACKEND_URL` in `frontend/index.html` from `http://localhost:4000` to the n8n base URL
5. Deploy `frontend/` to Vercel
6. Configure Cloudflare Access in front of the Vercel URL
7. Smoke test against production

Detailed checklists, n8n workflow specs, and credential locations will be added here at handoff time.
