# M17 Release readiness

**Vision:** somebody who has never seen this code can judge it, run it, release it and repair it.

**Builds:** whole-app audits, their fixes, measurements, guides and runbooks.
**Not here:** new features. Ideas found here go on a list for the owner.
**Branch:** `feat/m17-release-readiness`
**Read:** the whole spec against the whole app; [security](../engineering/security.md), [testing](../engineering/testing.md); the hardening list of the build.
**Skills:** `security-review`, `cso`, `performance`, `accessibility`, `tom-pr-review`, `docs-writing`

## Tasks

#### 1. `test: hold the app against the spec, line by line`
- A table, `docs/quality/spec-coverage.md`: each rule in spec sections 3 to 7, where it lives and the test that proves it. A rule without a test gets one, and a rule that is not met is fixed with a `fix:` commit of its own.

#### 2. `fix: close what the security review found`
- The threats of security.md tried one by one against the built app, dependencies checked, headers and storage read on every page, all of Git's history searched for secrets and personal data. Results in `docs/quality/security.md`.

#### 3. `perf: stay fast after ten years`
- Every route and page measured on `ten-years`: processor time, rows, first load, time to the first figure, drags. Results with numbers in `docs/quality/performance.md`. What misses its bar is fixed.

#### 4. `fix: work for everybody`
- Every page and flow by keyboard, with a screen reader's text, at 200% text, in forced colours, with reduced motion. Results in `docs/quality/accessibility.md`.

#### 5. `fix: close the hardening list`
- Each entry is fixed, or kept with a reason the owner can read.

#### 6. `docs: explain how to run, release and rescue the app`
- Runbooks: release and roll back, a database migration, restoring from D1's seven days and from an export (tried locally), a lost phone, every passkey lost, the free limits reached, a leaked secret. `README.md` with pictures from sample data. The owner's guide complete.

#### 7. `test: release it once without a server`
- The release runbook followed on the local runtime from an empty folder to a used app, by somebody who follows only the text: a fresh agent with no other context. Every place where it had to guess is fixed.

## Review focus

1. Something that is true only on a developer's computer (task 7).
2. A restore from an export into a new, empty app gives equal balances (task 6).
3. A migration on a database with real history: tried with the tables of each earlier milestone filled (task 6).
4. The free limits reached in the middle of saving: nothing half-stored, and the message is true (task 3).
5. Safari and Firefox: every story runs in WebKit and Firefox, apart from the virtual passkey (task 1).

## Done when

- The four quality pages hold results with numbers, dates and the commit they were measured on.
- What was never tested, such as real phones and real Cloudflare, is one list for the owner with the steps to test it.
