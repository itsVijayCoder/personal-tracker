# 0002 All changes go through one commit, sent as a D1 batch

Accepted, 25 December 2026

## Context

Money changes come in groups: an entry, the settlement of a bill, a goal's correction. D1 has no open-ended transaction, only a `batch` that is stored completely or not at all. An `UPDATE` that matches no row does not fail a batch.

## Decision

A use case returns nothing half-done: it builds a list of changes, each holding the row before and after, and calls `commit` once. The D1 version starts the batch with a statement that breaks a `CHECK` when a version has moved or a one-time thing is spent. It writes the undo record from the same list.

## Consequences

- Undo, conflict handling and "all or nothing" are written once and hold for every feature.
- A use case can be tested by looking at its list of changes, without a database.
- Rows are read before they are changed, so there is one extra read for each write.
- Very large changes, such as an import, are split into batches with their own `imports` row, and undone through that row.
