# Evaluation report - 2026-02-18 (Idris Calloway)

Dataset: curated test set v2. 500 documents selected and labelled by the delivery team from the customer's 2025 archive. Typed claim forms 240, medical invoices 140, repair estimates 120. No handwritten forms or faxes: OCR for those was not ready.

| Document type | Documents | Correct | Accuracy |
|---|---|---|---|
| Typed claim forms | 240 | 232 | 96.7% |
| Medical invoices | 140 | 130 | 92.9% |
| Repair estimates | 120 | 108 | 90.0% |
| Total | 500 | 470 | 94.0% |

Notes: confusion is mostly repair estimates read as medical invoices when the garage letterhead is missing.
