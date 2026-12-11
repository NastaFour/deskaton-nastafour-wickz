# ODD Feature Logbook — Kairos (Kit Operativo de Medicación para Familias)

- **Branch:** `feat/kairos-mvp`
- **Design Doc:** `docs/designs/cuidabien-mega-plan.md` (EGM v2, branded **Kairos**, Valve-grade modular layout)
- **Architecture Style:** Strict subsystem separation (`src/public/` contracts -> `src/core/` pure engine -> `src/server/` AI adapters -> `src/print/` PDFs -> `src/ui/` components -> `src/app/` Next.js 15 routes -> `panels/kairos/` Deska SDK v8 panel)

## Specs

- **S1 (Brand & Structure):** Name the product **Kairos** (`kairos-med-tracker`, token `KRS1:`, storage prefix `kairos:`). Enforce Valve-grade subsystem separation (`src/public/`, `src/core/`, `src/server/`, `src/print/`, `src/ui/`, `src/app/`, `panels/kairos/`), strict TypeScript, and header-only file comments (3-6 lines).
- **S2 (Ingesta & 1-Click Demo):** Single-flow web UI with zero login: patient name, allergies, emergency contact (name, relation, phone), meal times (breakfast, lunch, dinner, bedtime), multi-image upload (1-6 images `.jpg/.png/.webp`, compressed client-side `<= 960px` JPEG `0.72`), and visible **"Cargar caso de ejemplo"** button preloading "Doña Elena Martínez" + 4 clean demo photos (`public/demo/{losartan,ibuprofeno,omeprazol,metformina}.png`) including Losartán + Ibuprofeno.
- **S3 (Autonomous Pipeline — 2 JSON Endpoints + Local Scheduler):** Visible 3-step progress without developer jargon: `POST /api/extract` (Gemini 2.5 Flash multimodal OCR with Zod v4 `z.toJSONSchema()`, SHA-256 demo capture cache with 1 intentional `confidence: 0.68` Ibuprofeno item for photo-crop confirmation, deterministic Rx+box deduplication), `POST /api/interactions` (2-stage openFDA `limit=10` single-ingredient anti-combo filter + `pharm_class_epc` synonym expansion, discriminated `found | not_found | error`, `openfda_live` -> build-time harvested `openfda_verified_snapshot` fallback, Spanish alert writer with deterministic clinical regex post-guard enforcing `"Preguntar al médico: "` and banning clinical imperatives), and browser-local deterministic `buildSchedule()` (`ayunas`, `antes_de_dormir`, `con_alimentos`, `indistinto`, PRN bucket, `05:00` day sort, 4 blocks `manana`/`mediodia`/`tarde`/`noche`).
- **S4 (Editable Preview & Physical/Digital Deliverables):** Editable preview with photo-crop confidence confirm, manual add/edit/remove with live re-scheduling & openFDA re-check, 1-click **"Vista Impresora B/N (1 m)"** toggle, **PDF 1** Letter Landscape Fridge Schedule (`18-22 pt`, WCAG AAA, SVG icons, `Lu Ma Mi Ju Vi Sa Do` grid, **"Preguntar al médico:"** box + clinical disclaimer), **PDF 2** foldable Wallet Emergency Card (`171.2 x 54 mm`), **`.ics`** RFC 5545 (`X-WR-TIMEZONE`, `RRULE:FREQ=DAILY`, `COUNT` when `durationDays` set, `VALARM -PT10M`, UTF-8 75-byte line folding), and 1-click **Copy `KRS1:` compressed token** / download `kairos-plan.json`.
- **S5 (Deska Community Panel + Dex MCP):** `panels/kairos/` (`panel.json` `schema: 1`, `sdk: 8`, `permissions: ["agent", "notify"]`, `network: []`), themed with native `--deska-*` CSS tokens, loading `./core.bundle.js` compiled via `esbuild` (`pnpm build:panel`), live countdown, daily adherence persisted in `deska.storage` (`kairos:carePlan`, `kairos:taken:YYYY-MM-DD`), global `Ctrl+V` paste for `KRS1:` / JSON + 1-click Demo loader, and 3 MCP actions via `deska.on('agent.action')` + `deska.agent.respond(callId, result)`: `check_drug_interactions` (`minItems: 1`, `include_active_plan: true` + `deska.notify` on `severity: "alta"`), `get_next_dose` (midnight rollover), and `mark_dose_taken` (idempotent).
- **S6 (Clinical Safety & Verification):** Zero diagnoses or dosage changes anywhere; mandatory clinical disclaimer everywhere; `pnpm typecheck`, `pnpm test`, `pnpm build:panel`, `pnpm check:panel`, `pnpm build`, and `LIVE_FDA=1 pnpm test` all verified green.

## Shared Panel DOM Contract (`panels/kairos/index.html` <-> `app.js`)

- `#kairos-empty` (hidden when plan active) with `#btn-load-demo`, `#input-import-file`, `#input-paste-token`, `#btn-apply-token`
- `#kairos-active` (hidden when no plan) with `#patient-name`, `#patient-allergies`, `#alert-badge`, `#next-block-label`, `#countdown-value`, `#next-dose-time`, `#next-dose-meds`, `#btn-mark-taken`, `#today-progress`, `#schedule-list`, `#alerts-list`, `#btn-reset-plan`, `#status-toast`

## Tasks

- [x] **T1** (S1) — Bootstrap Valve-grade repo scaffold, configs, dependencies, and `src/public/*` contracts | Route: inline (Hito 0 shared foundation) | Commit: `e20403f`
- [x] **T2** (S1, S3, S5, S6) — Implement `src/core/*`, `src/server/*`, `src/app/api/*`, `scripts/*`, `panels/kairos/{panel.json,app.js,actions.js,core.bundle.js}`, and `test/*` | Route: delegated (`kairos-programmer`, disjoint edit surface) | Commits: `eba6be5`, `9501e55`
- [x] **T3** (S1, S2, S4, S5) — Author `DESIGN_SYSTEM.md`, generate `public/demo/*.png`, and implement `src/app/{layout,globals,page}`, `src/ui/*`, `src/print/*`, and `panels/kairos/{icon.svg,index.html,styles.css}` | Route: delegated (`kairos-designer`, disjoint edit surface) | Commit: `e468f6c`
- [x] **T4** (S1-S6) — Integration seam check, `README.md`, `pnpm typecheck`, `pnpm test`, `pnpm test:live-fda`, `pnpm build:panel`, `pnpm check:panel`, `pnpm build`, and frontend gate polish | Route: inline (orchestrator verification) | Commit: `e468f6c`
- [x] **T5** (S1-S6) — Code audit cleanup (split `CarePlanPreview`, deduplicate PDF fonts & openFDA harvester, fix Deska panel badge/CSS contract, security headers) | Route: inline (orchestrator audit) | Commits: `c911a42`, `b30c0dd`, `8017107`, `3634631`

## Log

- **L1 (User original request verbatim):** "vamos a usar kairos entonces, si el plan ya no deja dudas y es una estructura bien ordenada )importante ordenarla como lo hace valve con su codigo full ordenado tira un agente orquestador neon high con hydrogen en medion para el trabajo este sera el programador y un diseñador tmb con neon high"
- **L2 (Model dispatch note):** Runtime `invoke_subagent` exposes `inherit | pro | flash | flash_lite` (no explicit `hydrogen-medium` ID). Per `design-driven` model policy (no silent downgrade), Orchestrator (parent), `kairos-designer`, and `kairos-programmer` run on `inherit` (Gemini 4 Neon High) and this is disclosed transparently to the user.
