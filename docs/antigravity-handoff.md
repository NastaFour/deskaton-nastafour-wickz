# Local commit handoff

Work in the **`kairos-paper-loop` worktree**, on `feat/kairos-paper-loop`. The sibling `deskaton-nastafour-wickz` checkout is the user's existing `main`; leave its local changes alone. `aa4a32d` contains the initial acceptance plan. Subsequent changes are intentionally unstaged and uncommitted. Do not push or publish, and do not use a personal email.

## Suggested order

| Work unit | Keep together |
| --- | --- |
| `fix(ocr): refuse unverified photo readings` | Extraction route, request/response contracts, server OCR/model/alert adapters, intake and workspace, `test/ocr-contract.test.ts`, `docs/ocr-samples.md`. |
| `feat(paper): bind the printable week and its observation record` | `paper-sheet.ts`, `paper-record.ts`, core exports/bridge, fridge PDF/download, the three-row rehearsal fixture and `/ejemplo-papel`, corresponding sheet/record/rehearsal tests and docs, and the blank PDF in `docs/demo/`. Rebuild `panels/kairos/core.bundle.js` from this source slice. |
| `feat(reader): review paper marks and export the visit note` | Export bar, local photo reader, image analysis and note download with their tests and docs. Reuse the shared record: no second counter or alternate transfer shape. |
| `feat(panel): persist paper summaries by plan and week` | Panel action, manifest, storage, UI, `scripts/check-panel.ts`, runtime tests and panel instructions. Keep generated files with the source version that produced them. |
| `feat(home): introduce the caregiver handoff` | Home page and metadata, interactive fictional preview and styles, landing tests, `DESIGN_SYSTEM.md`, README and final task record. |

These are suggested boundaries, not pre-existing commits. Review `git status --short` and `git diff`; it is the actual diff that defines each unit. Run its tests before recording it. The feature log in [`odd/tasks/kairos-paper-loop.md`](../odd/tasks/kairos-paper-loop.md) distinguishes observed results from pending physical-photo, hosted-service and real Deska checks.

## What to test before recording the video

**Local evidence:** Digital strokes on the rasterized [shipped sheet](demo/hoja-ficticia-2026-12-07.pdf) changed the rendered one-page note from **19/21 to 20/21**. With simulated Deska storage, reopening the panel showed 19, then 20, then 20 after a repeat write. These are marked time slots, not confirmed doses. The independent checks covered the OCR request contract and late file/paste ordering, not the whole trip.

The build after the handoff-note fix passed: 80 tests passed and one opt-in live FDA check was skipped. Two generated notes with the same 19/21 total now distinguish an unreadable Sunday 08:00 slot from a blank Sunday 14:00 slot, and vice versa. In the earlier production smoke test, `/` and `/ejemplo-papel` returned HTTP 200 but the automated browser did not load the QA page. Check the reader and narrow layout on the device used for filming. The earlier visual audit flagged 78 pre-existing color literals in the two older PDFs.

1. Follow the [physical rehearsal](../README.md) with two photos of the same fictional sheet. Save the 19/21 note and real Dex/panel readback **before** marking Saturday in the third row. Save the 20/21 results, reopen, then repeat the second write and check it still shows 20. Do not substitute the landing animation for this footage.
2. With a first-time caregiver, compare the Kairos note with a chat photo plus message using equivalent fictional sheets. In each blind handoff, stop the clock only when the recipient states the total and points to the correct uncertain day and time. Record time, corrections, errors and the caregiver's preference. No real patient material or public uploads. Until measured, do not claim Kairos is faster.

## Before any public deployment

The local checks used Node **24.21.0**. The [December 9 Node.js security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) lists [24.24.0](https://nodejs.org/en/blog/release/v24.24.0/); rerun the project checks on a patched, supported runtime before hosting. No environment upgrade was made. On December 11, 2026, [OSV](https://osv.dev/) returned no advisory IDs for the nine exact **direct production npm dependency** versions installed here. That query did not cover transitive packages or establish the app's security.
