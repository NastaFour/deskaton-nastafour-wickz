# Try OCR with fictional materials only

**Without a key:** choose **Cargar caso de ejemplo (Doña Elena)**. The server matches the image bytes against its bundled samples and returns only the matching medicines, labeled `demo_cached_capture`. This reading does not contact Gemini. Editing a photo or mixing a sample with another image prevents a cache hit.

**With a configured vision service:** select a fictional image and check the permission box before submitting. The box starts unchecked and resets when the selection changes. Never enter real patient information or upload a real prescription, even with permission. The prototype is not for clinical decisions, diagnosis or treatment.

## `POST /api/extract`

The existing bounds apply: 1–6 JPEG, PNG or WebP images. `fictionalMaterialsConsent: true` authorizes sending **this batch** of fictional images to Gemini; `liveOcr: true` bypasses the sample cache but does not grant permission. Successful live readings are labeled `gemini_live`.

For a mixed-quality batch, the instructions ask the provider to warn about each unreadable image, even if another image is legible. The route returns provider warnings alongside readable results; if no medicines are legible, it returns `OCR_UNREADABLE`. No warning is not proof that every image was read correctly.

| Status | `code` | What to do |
| --- | --- | --- |
| 503 | `OCR_NOT_CONFIGURED` | Use the built-in sample. A server operator can configure `GEMINI_API_KEY` for fictional uploads. |
| 422 | `OCR_CONSENT_REQUIRED` | Use the sample, or explicitly confirm that the images are fictional and may be sent to Gemini. |
| 422 | `OCR_UNREADABLE` | Try a clearer fictional image. No legible medicines or an unusable model response is not a successful reading. |
| 503 | `OCR_UNAVAILABLE` | Retry later or use the sample. The provider failed or timed out. |

These errors return only `{ "code": "…", "error": "…" }`, with a Spanish message. They never contain medicines, a plan or the provider's diagnostic text. Invalid JSON or an invalid request still returns 400. OCR availability is separate from the subsequent openFDA interaction lookup.

OCR and alert rewriting use the server's `GEMINI_MODEL` (trimmed; default `gemini-3.5-flash-lite`). Consult the [Gemini API terms](https://ai.google.dev/gemini-api/terms) before enabling the service and the [model deprecation schedule](https://ai.google.dev/gemini-api/docs/deprecations) when choosing a model. The contract tests use local doubles, not a hosted model.
