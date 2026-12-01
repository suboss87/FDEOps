# Evaluation plan - summarisation assistant - v3, 2026-06-19 (Tobin Achebe)

## Purpose
Regression run before each prompt or model change. The next change (prompt v14) is planned for the week of 2026-07-06.

## Evaluation set
- Target size: 500 call transcripts with reviewer-written reference summaries.
- Current set: 180 synthetic transcripts written by the delivery team (set `syn-180`), with reference summaries. In use since April.
- Plan: add real transcripts to reach 500, so that accents, interruptions and long calls are represented.

## Measures
- Reviewer score for factual accuracy, 1 to 5. Pass: mean of 4.2 or higher and no summary scored 1.
- Missed-action rate (a promised call-back or document request missing from the summary). Pass: 3% or lower.

## Regression history on `syn-180`
| Date | Prompt | Mean accuracy | Missed-action rate |
|---|---|---|---|
| 2026-05-08 | v11 | 4.4 | 2.8% |
| 2026-05-29 | v12 | 4.5 | 2.2% |
| 2026-06-19 | v13 | 4.5 | 1.7% |
