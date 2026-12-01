# Load test report - 2026-10-08 (Niall Brekke)

Build under test: 4.2.0. Environment: staging, same instance sizes as production.

| Run | Readings per hour | Duration | p95 ingest latency | Errors | Result |
|---|---|---|---|---|---|
| 1 | 10,000 | 1 h | 0.8 s | 0 | Pass |
| 2 | 20,000 | 2 h | 1.4 s | 0 | Pass |

Pass threshold: p95 under 3 s and no errors.
Result: PASSED at 20,000 readings per hour.

Note: the load generator licence caps at 20,000 per hour. A higher cap was requested on 2026-10-06.
