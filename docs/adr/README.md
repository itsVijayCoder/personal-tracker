# Architecture decisions

One file for each decision that is expensive to change. The spec, section 2, holds the product decisions. Add the next number when a contract in `docs/engineering/architecture.md` changes or a new tool or service comes in. A decision is never edited after it is merged: a new one replaces it and says so.

| # | Decision | Status |
|---|---|---|
| [0001](0001-fixed-pages-and-one-api.md) | Fixed pages from Next.js, and one small API on a Worker | Accepted |
| [0002](0002-one-commit-port.md) | All changes go through one commit, sent as a D1 batch | Accepted |
| [0003](0003-own-sessions-with-passkeys.md) | Passkeys checked by a library, sessions of our own | Accepted |
| [0004](0004-four-entries-four-behaviours.md) | Four kinds of entry and four account behaviours | Accepted |
| [0005](0005-shared-contracts-and-rules.md) | Routes and money rules are written once and run on both sides | Accepted |
| [0006](0006-tools-and-versions.md) | Tools and versions | Accepted |
| [0007](0007-many-rows-that-point-elsewhere.md) | Many rows that point elsewhere are changed in one statement | Accepted |

```
# NNNN Title
Status, date
## Context    what forces a choice
## Decision   what we do
## Consequences   what gets easier, what gets harder, and when to look at it again
```
