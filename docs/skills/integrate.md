# integrate

Builds or changes a connection to a customer system and proves that a real input crosses the boundary to the agreed downstream result.

## Reach for it when

- You need a connector, an import or a write-back to the customer's system.
- An upstream API changed and the mapping must change with it.
- The upstream accepted a write but the response was lost.
- A retry could create a duplicate order, payment or ticket.

## Say this

```text
Northstar's order export must write to their ERP. Sometimes the response is lost after the ERP accepts the order. Build the adapter so a retry cannot create a duplicate.
```

## What you get

- A boundary map: producer, consumer, owner, direction and side effects.
- A narrow adapter in the repository's own patterns, with bounded timeouts and retries.
- A success case and relevant failure cases, such as denied access, malformed data, timeout or duplicate delivery.
- A completion report: the contract, the paths changed, the environment, evidence at each layer and remaining dependencies with owners.

## It's working if

- Configuration, authentication, connectivity, contract and end-to-end results are reported separately.
- Retries on writes rest on a verified idempotency or deduplication rule.
- An uncertain write stays unresolved, with an owner, until an authoritative receipt settles it.

## Limits

- A mock proves client behavior only. Missing live access is reported as a verification gap.
- It checks credentials by presence and scope. It never prints values.
- It does not replace live acceptance with a stub without saying so.

## Works with

- [build](build.md) for the rest of the slice.
- [debug](debug.md) when an existing connector misbehaves.
- [ship](ship.md) to release when authorized.
