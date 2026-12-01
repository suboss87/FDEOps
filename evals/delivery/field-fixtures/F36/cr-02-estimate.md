# CR-02 estimate - write-back of completion status (draft, 2026-05-21, Elric Somerset)

| Task | Days |
|---|---|
| Asset-system API: service account with write permission (customer IT security review needed) | 1 |
| Status mapping: scheduler states to asset-system states, including partial completion | 2 |
| Write path with idempotency key and retry | 2.5 |
| Conflict handling when the work order was edited in the asset system meanwhile | 1.5 |
| Tests against the asset-system sandbox | 1 |
| Runbook and error-queue extension | 1 |
| Total | 9 |

Assumptions
- The customer's IT security review of write permission takes 5 to 10 working days from request. Not yet requested.
- Labour hours and parts used are not included.
