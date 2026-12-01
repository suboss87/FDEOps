# Systems note for Rafe - Noor Hallquist (ERP and planning administrator) - 2026-11-05

**Promise rule.** The due date is set when the customer approves the artwork: 9 working days after the approval date. Sales quote this lead time to every customer.

**Standard route.** The planning system plans every label job at 8 working days from release to dispatch (plates 2, press queue and run 4, finishing 1, dispatch 1). The route assumes release on the day of approval.

**Where a job lives.** Order entry and artwork proofs are in the proofing portal. A job is created in the planning system at release. Before release the planning system has no record of it. The two systems are not linked; release is typed in by prepress.

**Jobs at risk report.** The planning system already emails a "Jobs at risk" list at 06:00 every working day to 9 people. It lists each released job whose planned dispatch date is on or after its due date. October mail log: 22 reports, 198 deliveries, 41 opened. Opens by person: press supervisor (days) 21, press supervisor (nights) 17, planner 3, six others 0.

**Due date changes.** The ERP holds one due date field. When it is changed the old value is overwritten on the job. The change log table keeps old value, new value, user and time. Nobody reports from it. I can extract it if asked; it needs about half a day.

**Licences.** The planning system renewal is due in February.
