# Git workflow

The history reads as a list of finished, working steps.

## Branches

- `main` always works, and is linear. Nothing is committed to it directly.
- One branch for each milestone or independent change: `<type>/<short-name>`, such as `feat/m04-access`.
- Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.

## Commits

One commit does one thing, and `pnpm check` passes on it. In a milestone, that is one commit for each task, with the title the plan gives. Split a commit when its title needs "and".

```
feat(money): keep safe to spend the same when a card is paid

Paying a card moved the bill from the horizon to the bank, and the
figure dropped twice.

Refs: spec 5, "Payday and safe to spend"

Files changed:
- src/modules/timeline/domain/set-aside.ts: counts the card once

Validation:
- pnpm check: passed, 212 tests
- Not run: browser tests

Reviewer checklist:
- [ ] A planned card payment before payday is still held back
```

- **Title:** `type(scope): what now happens`. Imperative, at most 72 characters, no full stop. The scope is a module or layer.
- **Body:** why, then what changed if the title does not say it.
- **Validation:** what really ran, with its result, and what did not.
- Leave out a section that would be empty.
- Credit people only: no tool names, generated footers or co-author lines for tools.
- Before committing: read the whole diff, stage files by name, look for secrets, stray output and anything personal. This repository is public.

`scripts/check-commit-message.sh` checks the title and the credit rule, in a local hook, in the gate and in CI. Run it on the message before committing.

## Pull requests

1. Rebase on `origin/main`.
2. Open it ready for review, with the template filled in. Start with the problem in plain words.
3. A reviewer who did not write it reads the whole branch.
4. Each finding is checked against the code first. An accepted one gets a failing test, then its own `fix:` commit. A rejected one gets a written reason.
5. `pnpm gate` passes on the last commit, and every finding is answered.
6. **Merge by fast-forward,** so the commit on `main` is the commit that was checked. Never squash.

Pushed history is not rewritten, except a milestone branch that is rebased on `main` before its merge, with `--force-with-lease`.

## Releases

A release is a tag, `v0.<milestone>.0`, on a commit of `main` with a passed gate. The owner deploys, with [the release runbook](../runbooks/release.md).
