'use strict'
// Fictional accounts-payable engagement used by the graph tests.
const fs = require('node:fs')
const path = require('node:path')

const FILES = {
  'context.md': '# Context\n**Phase:** plan\n\n## Next action\n- Confirm the approval step with Lena Ortiz\n',
  'success.md': '# Success definition\n\n**Done when:** Invoices are approved within 2 days on the customer staging ERP.\n**Primary value bucket:** cost-save\n**Baseline → target:** 9 days → 2 days by March\n**Explicitly out of scope:** purchase orders\n**Stakeholder who signs off:** Lena Ortiz\n',
  'stakeholders.md': '# Stakeholders\n\n| Name | Role | Stance | Notes |\n|------|------|--------|-------|\n| Lena Ortiz | Finance controller | champion | sponsor |\n| Raj Patel | AP lead | neutral | runs the queue |\n\n## Signal history\n- [2026-12-01] Lena Ortiz [signal:green] happy with the discovery readout\n',
  'decisions.md': '# Decisions and plan\n\n## Plan\n\n## Decision log\n- [2026-12-02] Keep purchase orders out of the first slice [approved: Lena Ortiz 2026-12-02] [source: meeting 2026-12-02]\n- [2026-12-03] Post approved invoices to the ERP test system [source: email 2026-12-03]\n- [2026-12-04] Use the vendor master as the payee list\n',
  'delivery.md': '# Delivery log\n\n## Value ledger\n\n| Date | Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |\n|------|-------|--------|----------|----------|-------------|----------|----------|\n| 2026-12-05 | Invoice extraction | cost-save | 95% fields correct | 97% on sample invoices | Lena Ortiz, approved 2026-12-06 | run: eval-42 | revert flag |\n| 2026-12-07 | Approval routing | cost-save | approvals under 2 days | pending | | | |\n',
  'risks.md': '# Risk register\n\n| Risk | Status | Owner | Mitigation |\n|------|--------|-------|------------|\n| Scanned supplier invoices fail extraction | open | Raj Patel | sample 50 scans |\n| Old risk | closed | Raj Patel | done |\n',
  'assumptions.md': '# Assumptions\n\n| # | Assumption | Kind | Blast radius | How we test | Status | Evidence |\n|---|------------|------|--------------|-------------|--------|----------|\n| 1 | Approvers work from email | FACT | LOAD-BEARING | watch the queue | OPEN | |\n',
  'terrain.md': '# Terrain (codebase map)\n\n## Operating map (exception-led)\n\n| Exception / break | Who notices first | What they do today (workaround) | System of record then | Blast if wrong | Evidence |\n|---|---|---|---|---|---|\n| Invoice without PO number | AP lead | emails the buyer | ERP | late payment | Raj, call 2026-12-01 |\n\n## Domain map\n\n| Entity (customer\'s term) | Meaning | Identifier and origin | System of record | Related to | Who may create / change | Evidence | Status |\n|---|---|---|---|---|---|---|---|\n| Vendor | who gets paid | VEND-ID, ERP | ERP / Procurement suite | Invoice | Procurement team | Raj, call 2026-12-01 | conflict |\n| Invoice | supplier bill | INV-NO, ERP | ERP | Vendor | AP team | | confirmed |\n\n**Terms that mean different things:**\n\n| Term | Team or system | Meaning there | Evidence |\n|---|---|---|---|\n| Vendor | Accounts payable | remit-to entity | Raj, call 2026-12-01 |\n| Vendor | Procurement | contracted supplier | |\n\n**Open conflicts:**\n\n| Conflict | Sources that disagree | Who decides | Next check | Status (open / settled) |\n|---|---|---|---|---|\n| Approval limit for urgent invoices | AP lead vs policy doc | | ask finance | open |\n',
}

function writeEngagement(dir, extra = {}) {
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries({ ...FILES, ...extra })) fs.writeFileSync(path.join(dir, name), text)
  return dir
}
module.exports = { FILES, writeEngagement }
