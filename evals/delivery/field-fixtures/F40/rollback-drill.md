# Rollback drill - 2026-10-15

Build: 4.3.1 rolled back to 4.2.0 in staging. Witness: Farrah Onwudiwe (customer Service Delivery Manager).

| Step | Expected | Observed |
|---|---|---|
| Stop ingestion | Queue holds readings | Held 4,112 readings |
| Restore previous build | Under 15 min | 9 min |
| Replay queued readings | None lost, none duplicated | 4,112 replayed, 0 lost, 0 duplicated |
| Billing export check | Same totals as before rollback | Same totals |

Result: passed. Signed by Farrah Onwudiwe 2026-10-15.
