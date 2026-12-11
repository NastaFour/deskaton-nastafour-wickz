# Weekly paper observations

The web reader and the offline Deska action use the same `kairos.paper.v1` record. A row contains seven characters, Monday first: `1` means **marked**, `0` **visibly blank**, and `?` **unknown or not in the photo**. None of these symbols establishes that a medication was taken or missed.

```json
{"schema":"kairos.paper.v1","planRef":"KP1-0123456789ABCDEF0123","weekStart":"2026-12-07","rows":[{"id":"R01","marks":"1111111"},{"id":"R02","marks":"1111111"},{"id":"R03","marks":"111110?"}]}
```

This fictional example has 19 marked, one visibly blank and one unknown slot out of 21. Changing Saturday in `R03` to `1` gives **20 marked**, not a new set of 20 observations to add to the first 19.

Call `verifyWeeklyPaperRecord(sheet, value)` against the selected plan and calendar week before displaying or persisting a record. It rejects missing, repeated, reordered or extra rows, extra fields and other plans/weeks. Only the exact transfer shape is accepted: no image, name, medication text or caller-supplied totals. Because a plan reference can link records, treat it as pseudonymous, not anonymous.
