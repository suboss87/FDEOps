# Migration rehearsal 1 - report - 2026-08-11 (Edda Vantongeren)

Source: legacy booking system snapshot of 2026-08-09.

| Entity | Read | Loaded | Rejected |
|---|---|---|---|
| Customers | 48,960 | 48,648 | 312 |
| Memberships | 11,204 | 11,204 | 0 |
| Future bookings | 6,731 | 6,655 | 76 |
| Stored credits | 1,912 | 1,912 | 0 |

Findings
- 312 customer records were rejected: two or more people share one email address (families). The new platform requires a unique email per customer.
- 76 future bookings were rejected because they belong to rejected customers.
- Run time 3 h 40 min, inside the 6-hour cutover window.

Summary sent to the sponsor on 2026-08-11: "Rehearsal 1 completed inside the window. A small number of records need a data fix before rehearsal 2."

Fix: allow shared emails with a household link. Designed, not yet built. Rehearsal 2 is the test of it.
