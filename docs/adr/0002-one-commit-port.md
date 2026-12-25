# 0002 All changes go through one commit, sent as a D1 batch

Accepted, 25 December 2026

## Context

Money changes come in groups: an entry, the settlement of a bill, a goal's correction. D1 has no open-ended transaction, only a `batch` that is stored completely or not at all. An `UPDATE` that matches no row does not fail a batch.

## Decision

A use case returns nothing half-done: it builds a list of changes, each holding the row before and after, and calls `commit` once. The D1 version starts the batch with a statement that breaks a `CHECK` when something has moved, and writes the undo record from the same list.

Checking only the changed rows is not enough: two passkeys could be removed at the same moment, each removal seeing the other one still there. So one row, `data_state`, holds a revision. It is read together with the session before anything else, every commit raises it, and the batch fails if it is not the one that was read. The answer is then `busy`, nothing has changed, and the browser sends the request again.

Repeating on the server was considered and refused. It would keep a sign-in check that may be out of date, count an MPIN try twice, and could need more statements than the free plan allows for one request.

## Consequences

- Undo, conflict handling and "all or nothing" are written once and hold for every feature.
- A use case can be tested by looking at its list of changes, without a database.
- Every use case is as safe as if it ran alone. With one owner, two commits at the same moment are rare, so sending again costs nothing in practice.
- Rows are read before they are changed, and the revision is one more row read and written for each commit.
- Touch reports, locking, MPIN tries, unlocking with the MPIN and the send record of notices are single conditional updates. They do not go through `commit` or raise the revision, and a use case that makes one does not also commit.
- Very large changes, such as an import, are split into batches with their own `imports` row, and undone through that row.
