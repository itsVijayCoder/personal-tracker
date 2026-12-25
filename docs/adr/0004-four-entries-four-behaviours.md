# 0004 Four kinds of entry and four account behaviours

Accepted, 25 December 2026

## Context

An earlier draft had fourteen kinds of transaction, and every new kind of account needed new rules. Accounts, types and categories must be the owner's to define.

## Decision

An entry is an expense, income, refund or transfer. Accounts, cards, loans, savings and people are all rows in `accounts`. Each type has one of four behaviours: spend, aside, card, loan. `effect(entry)` is the only function that says what an entry does.

## Consequences

- A new type of account is a row, not a release.
- Names such as "Card bill paid" are worked out from the two sides.
- What makes a card a card is in one file. Code elsewhere asks the behaviour, never its name.
- People share a table with accounts, so every list must say which it wants.
