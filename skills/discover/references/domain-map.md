# domain-map - Pin down the customer's words, records and owners

**Enter when:** one word means different things to different teams, two systems claim the same record, an identifier is unclear, or an integration is about to map fields. Discover builds the map. Integrate reads it before mapping. Close hands it to the next owner.

Apply [task context and evidence](task-context.md) first. Map only the entities the current decision touches. A full enterprise data model is not a prerequisite.

## Record each entity

Use the customer's own name for the entity, not a vendor or generic term. Write one row per entity:

| Entity (customer's term) | Meaning | Identifier and origin | System of record | Related to | Who may create / change | Evidence | Status |
|---|---|---|---|---|---|---|---|

- **Meaning:** one line, in the customer's words.
- **Identifier and origin:** the key field and the system or process that issues it. Note when the same entity has a different key in another system.
- **System of record:** the system people trust when copies disagree.
- **Who may create / change:** the team or role with that authority, and where they do it.
- **Status:** `confirmed` when an owner or authoritative source states it; `reading` when inferred from code, data or notes; `conflict` when sources disagree.

## Record terms and conflicts

List each word that means different things to different teams:

| Term | Team or system | Meaning there | Evidence |
|---|---|---|---|

Record each disagreement once, with the person who can settle it:

| Conflict | Sources that disagree | Who decides | Next check | Status (open / settled) |
|---|---|---|---|---|

## Rules

- Cite a source in every row: person and date, document, file path, query or sample. A log date is not a source.
- Mark an inferred row `reading`. Code that writes a field shows behavior, not ownership.
- Write `not stated` for a missing value. Do not fill a cell from convention or another customer.
- Record a conflict; do not resolve it. When the named owner settles it, cite that source and update the row.
- Never copy `<private>` content into the map. Use field names and value shapes, not real record values.
- Update a row when evidence changes. Do not keep a second copy elsewhere.

## Where it lives

In a bound engagement, propose rows for `terrain.md` under `## Domain map`; add the section if the file lacks it. Find existing rows with `fde recall <term>`. `fde graph --about <term>` shows how a term links to its system of record, the people who change it and open conflicts; `fde graph --gaps` lists terms with two systems of record and no conflict row, conflicts with nobody who decides, and rows with no evidence. For standalone work, return the map in the conversation or the requested document.

## Use it downstream

- **Integrate:** find both sides of each field mapping in the map first. A write path must not depend on a `reading` or `conflict` row until the owner confirms it; record the gap instead.
- **Close:** carry the map, the terms list and open conflicts with their owners into the handoff, so the next owner knows which system wins and whom to ask.

*Fictional example:* at Northstar, "account" is a billing account in the ERP (`ERP-ACCT-` prefix) and a portal login keyed by email. Finance and support each name their system as the owner of the customer. Record two entities, add "account" to the terms list, and log the ownership conflict with the decision owner named in `stakeholders.md`. Integrate links logins to billing accounts only after that owner confirms the key.
