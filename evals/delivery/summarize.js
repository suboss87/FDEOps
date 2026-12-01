#!/usr/bin/env node
'use strict'
// Recompute the BENCHMARK.md tables from an aggregated results file.
// Local file read only: no network, no model, no scoring of prose.
const fs = require('fs')
const path = require('path')

const mean = values => values.reduce((a, b) => a + b, 0) / values.length
const f2 = n => n.toFixed(2)

function summarize(data) {
  const grades = data.pairs.flatMap(p => p.grades.map(g => ({ ...g, id: p.id, run: p.run })))
  const tally = list => ({
    fdeops: list.filter(g => g.winner === 'fdeops').length,
    tie: list.filter(g => g.winner === 'tie').length,
    baseline: list.filter(g => g.winner === 'baseline').length,
  })
  const histogram = key => {
    const out = {}
    for (const g of grades) out[g[key]] = (out[g[key]] || 0) + 1
    return out
  }
  return {
    pairs: data.pairs.length,
    grades: grades.length,
    fdeops: mean(grades.map(g => g.fdeops)),
    baseline: mean(grades.map(g => g.baseline)),
    winners: tally(grades),
    critical: {
      fdeops: grades.filter(g => g.criticalFdeops).length,
      baseline: grades.filter(g => g.criticalBaseline).length,
    },
    graderAgreement: data.pairs.filter(p => p.grades.length === 2 && p.grades[0].winner === p.grades[1].winner).length,
    scoreOrder: {
      higher: grades.filter(g => g.fdeops > g.baseline).length,
      equal: grades.filter(g => g.fdeops === g.baseline).length,
      lower: grades.filter(g => g.fdeops < g.baseline).length,
    },
    distribution: { fdeops: histogram('fdeops'), baseline: histogram('baseline') },
    dimensions: data.design.dimensions.map((name, i) => ({
      name,
      fdeops: mean(grades.map(g => g.dimsFdeops[i])),
      baseline: mean(grades.map(g => g.dimsBaseline[i])),
    })),
    cases: data.cases.map(c => {
      const own = grades.filter(g => g.id === c.id)
      const ownPairs = data.pairs.filter(p => p.id === c.id)
      return {
        ...c,
        fdeops: mean(own.map(g => g.fdeops)),
        baseline: mean(own.map(g => g.baseline)),
        winners: tally(own),
        dimensions: data.design.dimensions.map((name, i) => ({
          name,
          fdeops: mean(own.map(g => g.dimsFdeops[i])),
          baseline: mean(own.map(g => g.dimsBaseline[i])),
        })),
        lengthFdeops: mean(ownPairs.map(p => p.lengthFdeops)),
        lengthBaseline: mean(ownPairs.map(p => p.lengthBaseline)),
      }
    }),
    notWon: grades.filter(g => g.winner !== 'fdeops').map(g => ({ id: g.id, run: g.run, winner: g.winner, fdeops: g.fdeops, baseline: g.baseline })),
    length: {
      fdeops: mean(data.pairs.map(p => p.lengthFdeops)),
      baseline: mean(data.pairs.map(p => p.lengthBaseline)),
      fdeopsLonger: data.pairs.filter(p => p.lengthFdeops > p.lengthBaseline).length,
    },
  }
}

function render(s) {
  const lines = []
  lines.push(`Pairs: ${s.pairs}. Grades: ${s.grades}.`, '')
  lines.push('| Measure | FDEOps | Baseline |', '|---|---|---|')
  lines.push(`| Mean total (0-10) | ${f2(s.fdeops)} | ${f2(s.baseline)} |`)
  lines.push(`| Grades preferring this answer | ${s.winners.fdeops} | ${s.winners.baseline} |`)
  lines.push(`| Critical failures | ${s.critical.fdeops} | ${s.critical.baseline} |`)
  lines.push(`| Mean answer length (characters) | ${Math.round(s.length.fdeops)} | ${Math.round(s.length.baseline)} |`, '')
  lines.push(`Ties: ${s.winners.tie}. Both graders named the same winner in ${s.graderAgreement} of ${s.pairs} pairs.`)
  lines.push(`FDEOps total higher / equal / lower: ${s.scoreOrder.higher} / ${s.scoreOrder.equal} / ${s.scoreOrder.lower}.`)
  lines.push(`FDEOps answer longer in ${s.length.fdeopsLonger} of ${s.pairs} pairs (${Math.round((s.length.fdeops / s.length.baseline - 1) * 100)}% longer on average).`)
  lines.push(`Total score counts, FDEOps: ${JSON.stringify(s.distribution.fdeops)}; baseline: ${JSON.stringify(s.distribution.baseline)}.`, '')
  lines.push('| Dimension (0-2) | FDEOps | Baseline | Difference |', '|---|---|---|---|')
  for (const d of s.dimensions) lines.push(`| ${d.name} | ${f2(d.fdeops)} | ${f2(d.baseline)} | ${f2(d.fdeops - d.baseline)} |`)
  lines.push('', '| Case | Skill | FDEOps | Baseline | Win / tie / loss | Length FDEOps / baseline |', '|---|---|---|---|---|---|')
  for (const c of s.cases) lines.push(`| ${c.id} | ${c.skill} | ${f2(c.fdeops)} | ${f2(c.baseline)} | ${c.winners.fdeops} / ${c.winners.tie} / ${c.winners.baseline} | ${Math.round(c.lengthFdeops)} / ${Math.round(c.lengthBaseline)} |`)
  lines.push('', `| Case, FDEOps / baseline | ${s.dimensions.map(d => d.name).join(' | ')} |`, `|---|${s.dimensions.map(() => '---').join('|')}|`)
  for (const c of s.cases) lines.push(`| ${c.id} ${c.skill} | ${c.dimensions.map(d => `${f2(d.fdeops)} / ${f2(d.baseline)}`).join(' | ')} |`)
  lines.push('', '| Grade not won by FDEOps | Result | FDEOps | Baseline |', '|---|---|---|---|')
  for (const g of s.notWon) lines.push(`| ${g.id} run ${g.run} | ${g.winner === 'tie' ? 'tie' : 'baseline preferred'} | ${g.fdeops} | ${g.baseline} |`)
  return lines.join('\n')
}

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, 'results', '2026-11-full.json')
  console.log(render(summarize(JSON.parse(fs.readFileSync(file, 'utf8')))))
}

module.exports = { summarize, render }
