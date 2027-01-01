# Tests

A test exists because a realistic mistake would break it. One that repeats the code, or that nothing could break, is deleted.

| What | Tool | Rule |
|---|---|---|
| `domain`, `shared` | Vitest in Node | Test first. Every rule in spec section 5 has a named test. Properties with fast-check where a rule says "never", "always" or "the same". Those about safe to spend are in `tests/properties`, with 2,000 cases each and 60,000 in the gate (`PROPERTY_CASES`). Those about goals are in `tests/goals`, with as many households in five files that run side by side. |
| `application` | Vitest in Node, with in-memory ports that give rows in no order, and a fixed clock | Test first. Each use case has its refused cases. |
| `infrastructure`, `platform`, `server` | Vitest in the Workers runtime, with a real local D1 | Contract tests against both versions of each port. Guards, undo, access. |
| `components/patterns` | Vitest in a browser page (Playwright) | Behaviour: keys, focus, reduced motion. Looks are checked in the gallery. |
| Flows | Playwright, on the built app in `wrangler dev`, at 390 and 1100 wide, with axe | One story for each milestone, from start to finish, with Chrome's virtual passkey device. |

## Rules

- **Time is an input.** Tests use a fixed clock and time zone `Asia/Kolkata`. Nothing calls `Date.now()` outside `platform/clock.ts` and `client/clock.ts`, and a lint rule checks it.
- **Made-up data only,** from `tests/fixtures`. The people are Ravi and Meena, the bank is "Main bank".
- **Every route has a line in `tests/worker/every-route.test.ts`.** It sends one request on ten years of entries and counts statements, rows and the size of the answer. A route without a line fails the test.
- **A task that an owner has in the first days is in `tests/e2e/first-days.spec.ts`,** which begins on Home and finds its way by the words on the screen.
- **No sleeping.** Wait for something to be true.
- **Each browser test starts from its own database state,** so any one can run alone and in any order.
- **A story writes to the database only through `tests/helpers/database.ts`.** That is a second process beside the app, and SQLite refuses a second writer at once, which the app answers with 500. So the stories reach the app through `tests/helpers/front.ts`: a write waits until the app has finished what it was asked, and what a page asks meanwhile waits too.
- **An answer of 500 or more is in the output of the stories,** as the line of the server's log.
- **A failing test is never skipped, weakened or given a longer limit** to make it pass. If it passes alone twice, it goes on the hardening list with both results. If it also fails alone, it is a bug.
- A fix starts with the test that shows the bug.

## Commands

| Command | Runs | When |
|---|---|---|
| `pnpm test <file>` | One file | While working |
| `pnpm check` | Format, lint, types, unit and Workers tests, copied code, unused code | Before every commit |
| `pnpm build` | Fixed pages, headers file, and the build checks: size, no data in pages, header length, and how much code a request runs for the first time | Before a pull request |
| `pnpm test:e2e` | Browser stories on the built app. GitHub runs them in three parts side by side | Before a pull request |
| `pnpm check:limits` | How long sign-in and unlocking take on a warm Worker of this computer, against our 5 ms | After a change to a heavy request |
| `pnpm gate` | All of it from a clean install on one exact commit, with a receipt | Before a merge |

The spec, section 7, lists the situations that must be covered. Each milestone names the ones it owns.
