# Kairos: from pen marks to a weekly record
Branch `feat/kairos-paper-loop`, base `bb71235`; local work-unit commits, ask-on-risk if publishing is requested. Forecast: 900–1,400 authored lines, generated bundle excluded.
Runner: pnpm + Vitest; `pnpm typecheck`, `pnpm test`, `pnpm build:panel`, `pnpm check:panel`. Use fictional materials only.

## Specs
- S1. “Remove silent demo_fallback behavior when processing custom user images” and return a “structured HTTP 503/422 error”. The explicitly labeled sample still works offline. Never send a nonconsenting upload to the vision service or return sample medicines for an unknown photo.
- S2. “printed, pen-marked FridgeSchedulePdf”: bind its seven weekday cells per scheduled time slot to an opaque plan revision, an explicit Monday and printed row identifiers. Exclude as-needed items; keep older KRS1 plans importable.
- S3. “provide 1-click confirmation for uncertain boxes”. Accepted example: “19/21 a 20/21 casilleros marcados”. Read the actual image or label the mode assisted. Unknown is not blank. Refuse mismatched sheets; produce the updated one-page visit note without changing medication or implying ingestion.
- S4. “record_weekly_paper_summary”, “network: []”. Dex writes; reopening the panel displays the result. Repeating a summary is not additive. Do not mix two plans, weeks, or weekly paper records with daily completion.
- S5. “un historial de commits para que vean de forma ordenada como va evolucionando el proyecto”; “usa mis skills y referencias de paginas webs reales”. Provide a reproducible judge path, Spanish product copy, sources, and honest limits on physical, hosted and Deska proof. No publishing.

## Tasks
- T1 | S1 | delegated: independent OCR trust slice paired with T2 | active | commit pending
- T2 | S2 | delegated: independent sheet identity and print slice paired with T1 | active | commit pending
- T3 | S3 | after T2: paper reading, confirmation and visit note | queued | commit pending
- T4 | S4 | after T2: offline panel persistence and isolation | queued | commit pending
- T5 | S1–S5 | inline: integration, judge guide and verification | queued | commit pending

## Log
- L1: bueno entonces estaria bien que procedieras con este plan
- L2: The accepted scope supersedes automatic clinical rescheduling, the larger drug catalog and action-count targets. Base: 24 passed, 1 live test skipped; typecheck and panel check passed. Existing checkout and untracked strategy draft preserved.
