# 0002 All changes go through one commit, sent as a D1 batch

Accepted, 25 December 2026

## Context

Money changes come in groups: an entry, the settlement of a bill, a goal's correction. D1 has no open-ended transaction, only a `batch` that is stored completely or not at all. An `UPDATE` that matches no row does not fail a batch.

## Decision

A use case returns nothing half-done: it builds a list of changes, each holding the row before and after, and calls `commit` once. The D1 version starts the batch with a statement that breaks a `CHECK` when something has moved, and writes the undo record from the same list.

Checking only the changed rows is not enough: two passkeys could be removed at the same moment, each removal seeing the other one still there. So one row, `data_state`, holds a revision. It is read before anything else, every commit raises it, and the batch fails if it is not the one that was read. The use case then runs again.

## Consequences

- Undo, conflict handling and "all or nothing" are written once and hold for every feature.
- A use case can be tested by looking at its list of changes, without a database.
- Every use case is as safe as if it ran alone. With one owner, two commits at the same moment are rare, so running again costs nothing in practice.
- Rows are read before they are changed, and the revision is one more row read and written for each commit.
- Touch reports, MPIN tries and the send record of notices do not go through `commit` and do not raise the revision.
- Very large changes, such as an import, are split into batches with their own `imports` row, and undone through that row.
