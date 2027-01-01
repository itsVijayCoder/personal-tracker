# 0007 Many rows that point elsewhere are changed in one statement

Accepted, 26 December 2026

## Context

A smaller category that is removed gives its entries to the main one. After some years these are thousands. A `Change` holds the whole row before and after, so they would be read, sent and kept for Undo in full, and a request may send 50 statements.

## Decision

`Change` has a fourth form, `repoint`: a table, a column, the ids of the rows, and where the column points from and to. It is one statement, and the ids are one bound value. A row that points elsewhere by the time it is stored is left alone.

Undo turns `from` and `to` round and keeps the ids. So it gives back the entries that are still where they went, and leaves those that somebody has moved on or deleted since.

It asks for no version of each row, because the revision already says that nothing has changed since the ids were read. It raises the version of each row it changes, so a screen that still shows an old one is refused.

## Consequences

- Removing a category costs the same few statements whether it was used once or for ten years.
- The ids are read in a batch of their own, and only when a category with entries goes.
- Undo of a removal could be partial, where every other Undo is all or nothing. Since M11 only the last commit can be undone, so all of them are still where they went.
- Look at it again when something else than one column has to change for thousands of rows. An import has its own way (0002).
