# Match a fridge sheet to its plan and week

Use **fictional records only** for printing, photography and demonstrations. The fridge PDF still displays the patient's name, allergies, medications and emergency contact. The short reference does not anonymize the document.

## Print and match

1. Call `downloadFridgeSchedulePdf(plan)` for the local calendar week, or pass an explicit Monday such as `downloadFridgeSchedulePdf(plan, "2026-12-07")`. The download filename is unchanged.
2. On the sheet, find **Lunes**, **Referencia** and **Fila** beside the weekday grid. Each scheduled time slot has seven boxes, Monday through Sunday. Several medicines in one slot still have only seven boxes. As-needed medicines are listed separately without boxes.
3. For a photo, keep the reference, Monday, row IDs, weekday headings and all relevant boxes in frame. Exclude the patient banner, contact details and medication text where possible. Treat even a crop as sensitive. If a key or box is unreadable, do not infer it from a name, clock time or photo date. A mark records what is on paper, not whether someone took medication.

## Shared interface

Import from `@/core` in the app; the panel bridge exports the same helpers. Nothing is added to the KRS1 payload. For direct PDF rendering, await `buildFridgeScheduleDocument(plan, weekStart?)` before passing the document to the renderer.

| Call | Result |
| --- | --- |
| `currentPaperWeek(date?)` | Local calendar Monday as `YYYY-MM-DD`, not the UTC date of the instant. |
| `isPaperWeek(value)` | True only for a real Monday in that exact format. |
| `await getPaperPlanRef(plan)` | `KP1-` plus the first 10 bytes of SHA-256 in uppercase hex. Not a token, personal ID or proof of authorship. |
| `await createPaperSheet(plan, weekStart)` | `{ planRef, weekStart, rows: [{ id, doseId, time }, …] }` in print order. Invalid weeks, invalid plans and duplicate dose IDs are rejected. An empty schedule gives `rows: []`. |

KP1 hashes UTF-8 JSON of the `CarePlanSchema` result with sorted object keys and original array order. Only top-level `generatedAt` and each scheduled slot's `takenToday` are omitted. Patient, regimen, as-needed items and nonprinted fields all participate. No Web Crypto means no reference; there is no weaker fallback.

Match **both** `planRef` and `weekStart` before interpreting `R01`, `R02`, etc. The label grows beyond `R99`; rows are not capped at two digits. Inside that sheet, map the label to its exact serialized `doseId`. `buildSchedule` supplies distinct IDs even when two slots have the same time; neither the clock time nor a row ordinal is a plan key. Never rebuild the regimen or update daily completion from these marks.
