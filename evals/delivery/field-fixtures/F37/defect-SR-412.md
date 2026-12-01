# SR-412 - No products returned for queries with a size and a hyphen

Severity: 2
Raised: 2026-06-05 by Anneke Voss
Status: Open - fix in review, not deployed

Description
The new ranker's tokeniser drops the hyphenated term when a size follows. "t-shirt xl", "v-neck m" and "half-zip l" return zero products on the new ranker and normal results on the old one.

Impact estimate (Anneke, 2026-06-12)
Queries of this shape are about 1.4% of all searches. They account for most of the difference in zero-result rate between the two arms.

History
- 2026-06-09 Fix written by Corin Adeyemi.
- 2026-06-12 Two more examples from merchandising. Fix in code review.
