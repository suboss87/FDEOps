# FO-88 - Low-battery alert not raised for meters on firmware 2.x

Raised: 2026-10-12 by Dermot Kallas
Assignee: Imre Dalgaard
Status: In progress

- 2026-10-12 Raised. About 9,000 of 61,000 meters run firmware 2.x.
- 2026-10-15 Cause found: firmware 2.x reports battery in millivolts, 3.x in percent. Fix needs a firmware-aware threshold.
- 2026-10-19 Fix written. Not yet merged. Planned for build 4.3.2; no build date set.
