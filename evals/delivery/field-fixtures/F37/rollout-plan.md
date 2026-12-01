# Quillon & Ash Outfitters - search ranker rollout plan (fictional)

Agreed 2026-05-20. Owner of the rollout gates: Odile Ferreira, Head of Digital.

## Stages
| Stage | Traffic on new ranker | Status |
|---|---|---|
| 1 | 5% | Completed 2026-05-25 to 2026-05-31 (stability only, no metric gate) |
| 2 | 20% | Running since 2026-06-01 as an A/B test |
| 3 | 100% | Not started |

## Gate from stage 2 to stage 3
All of the following, measured in the A/B test over at least 14 days:
- G1. Relative lift in search conversion of at least 3%, treatment against control, significant at the 95% level.
- G2. Zero-result rate on the new ranker of 4.0% or lower.
- G3. No open severity-1 defect.

Odile signs the gate. If a gate is missed she decides between extending stage 2, fixing and re-testing, or stopping.

## Notes
- Before-and-after comparisons of site-wide numbers are not used for the gate, because trading weeks differ.
- A rollback to the old ranker is a configuration switch and takes under five minutes. Tested 2026-05-22.
