# Implementation plan

**Vision:** open the app, touch the fingerprint reader, and know within a second whether you are okay, what is coming, and what needs a decision. It never costs money and never shows a confident number that is wrong.

The [design spec](../superpowers/specs/2026-12-25-personal-tracker-design.md) says what the app does. [docs/engineering](../engineering/architecture.md) says how code is written. This folder says in which order, and what "done" means. If two of them disagree: the spec wins on behaviour, the engineering pages win on code, and this folder is corrected.

## The milestones

Each one is a branch, a pull request and a tag. `main` works after every one of them.

| # | Milestone | When it is merged | Spec step |
|---|---|---|---|
| [M1](m01-foundation.md) | Foundation | A page and an API run on the real stack, and every rule in `docs/engineering` that a machine can check is checked | 1 |
| [M2](m02-design-system.md) | Design system and navigation | Every shared component exists in a gallery, and you can move between the places on phone and desktop | 1 |
| [M3](m03-data-and-api.md) | Data and API core | A change is stored completely or not at all, can be undone, and travels through one checked route | 1 |
| [M4](m04-access.md) | Sign-in and lock | You can set up, sign in, lock, and unlock by fingerprint or MPIN | 0, 1 |
| [M5](m05-money-rules.md) | Money rules | Safe to spend is right in every situation the spec names, proved without a screen | 2 |
| [M6](m06-your-lists.md) | Lists you own | You can define any number of accounts, cards, types and categories | 3 |
| [M7](m07-adding-money.md) | Adding money | You can add, find, change, delete and undo any entry | 3 |
| [M8](m08-repeating-money.md) | Repeating money | Bills, subscriptions, salary and card bills look after themselves | 3 |
| [M9](m09-home.md) | Home and first run | You can start from nothing and see the next 30 days | 3 |
| [M10](m10-spending-and-accounts.md) | Spending and accounts | You can see where money went and check every balance. **Ready for daily use.** | 3 |
| [M11](m11-income-and-plan.md) | Income and Plan | Budgets, goals, loans, people and the remaining money cards | 4 |
| [M12](m12-settings-and-import.md) | Settings and your history | The app fits your habits, and old entries can be brought in | 4 |
| [M13](m13-health.md) | Health and reminders | Weight, BMI, waist, sleep and your own measures | 5 |
| [M14](m14-ideas-and-documents.md) | Ideas and documents | All four areas share the horizon | 6 |
| [M15](m15-review-and-notifications.md) | Sunday review and notifications | Two minutes a week keep everything current | 7 |
| [M16](m16-offline-and-delete.md) | Offline and delete | Entries survive a lost connection, and everything can be removed | 7 |
| [M17](m17-release.md) | Release readiness | The whole app is audited, measured and documented | 7 |
| [M18](m18-typed-line.md) | Typing one line | Optional. Starts only if the owner asks. | 7 |

```mermaid
flowchart LR
  M1 --> M2 --> M3 --> M4
  M4 --> M5 --> M6 --> M7 --> M8 --> M9 --> M10
  M10 --> M11 --> M12
  M10 --> M13 --> M14 --> M15
  M12 --> M15 --> M16 --> M17
  M10 -.owner uses it daily.-> R1((Release 1))
  M17 -.-> R2((Version 1))
```

They are built one after the other, in number order. The arrows show what truly depends on what, for the day something has to wait.

## How a milestone file works

| Part | Meaning |
|---|---|
| Vision | What it is for. Decides every question the text leaves open. |
| Builds, Not here | The scope. Something missing from "Builds" is not added while building. |
| Read | The spec sections and prototype screens it implements. They hold the exact rules and words. The plan does not repeat them. |
| Contracts | Names and types that later milestones use. Fixed. |
| Tasks | One commit each, in order, with its title. Tests are named with the values they must prove. |
| Review focus | The mistakes most likely to hurt a person. Each has a test in one of the tasks. |
| Done when | Checks that anybody can repeat. |

File names in a task are the expected ones. A builder may split a file, and may order the inside of a module as it fits. Names under "Contracts" stay.

### For the builder

1. Read the milestone, the sections it names, and `AGENTS.md`. Open the prototype and use the screens you are about to build.
2. Write the first failing test of task 1. Work through the tasks in order, one commit each.
3. A step is finished when its tests pass and `pnpm check` is clean. A screen is finished when it also matches the prototype at 390 and 1100 wide, by day and night, in all five states of [ui.md](../engineering/ui.md).
4. If the plan is wrong, follow the spec, fix the plan in the same commit and say so in the pull request. If the spec is silent, take the choice that cannot show a wrong number, lose data or cost money, and write it down.
5. End with the story: one browser test that walks through the milestone as the owner would.

### Ready to start

The milestones it depends on are in `main`, and nothing it needs is waiting for the owner.

### Done, for every milestone

- Every "Done when" line is true and every test it names exists.
- `pnpm gate` passes on the last commit, and every review finding is fixed or answered.
- The gallery, `AGENTS.md`, the spec and the engineering pages match the code.
- Home still loads within the size budget, and no request passes its limits.
- The pull request says what was tested and what was not.

## Bars that hold from the first milestone

| Bar | Value | Checked by |
|---|---|---|
| First load of any page | under 300 KB of compressed script | `pnpm build` |
| Processor time of one request | under 5 ms, on 10 years of entries | The test Worker, `pnpm check:limits` and `check-first-run` in `pnpm build` ([what each says](../engineering/data.md#processor-time)) |
| Accessibility | WCAG 2.2 AA, no axe findings | browser tests |
| Text contrast | 4.5 for text, 3 for marks | token test |
| Copied code | under 1.5% of `src` | `pnpm dup` |
| Coverage of `domain` | every branch | `pnpm test` |
| Cost | ₹0 | no paid service, plan or package in the diff |

## What only the owner can do

Work never stops for these. What depends on them is prepared, described and left ready.

| When | What | Until then |
|---|---|---|
| After M4 | Sign in to Cloudflare and run the test kit on a phone: fingerprint, processor time, the scheduled job (spec step 0) | Everything runs in Cloudflare's local runtime |
| After M4 | Choose the web address, before the first real passkey | One value in `wrangler.jsonc`, `localhost` for now |
| After M10 | First real deployment, set-up code, real balances, a week of use, the navigation check in spec section 8 | Sample data |
| After M15 | Allow notifications on a real phone | Tested with a local push receiver |
| After M17 | Version 1 on the real address, two-factor sign-in on the Cloudflare account | |
| Any time | M18, yes or no | Not built |

## Where each part of the spec is built

| Spec | Milestones |
|---|---|
| 3 Places | M2 shell, then each place with its milestone |
| 4.1 Horizon | M5 rules, M9 screen |
| 4.2 Decision stack | M9 stack and three cards, M11 money cards, M13 weigh-in and reminder, M14 idea and document, M16 possible match |
| 4.3 Adding things | M7 money, M8 repeat, date ahead and matching, M13 health and reminder, M14 idea and document, M18 typed line |
| 4.4 Subscriptions, 4.5 Loans | M5 rules, M8 items, M11 screens |
| 4.6 Health | M13 |
| 4.7 Sunday review | M15 |
| 4.8 First run | M4 steps 1 to 3, M9 steps 4 to 7, M13 step 8 |
| 4.9 Sign-in and unlock | M4 |
| 4.10 Money, day to day | M6 lists, M7 entries, M10 Spending and Accounts, M11 Income and Plan, M12 history |
| 4.11 Settings | M4 Privacy, M10 Look and export, M12 Home, Money and Adding, M13 Health, M15 Reminders, M16 delete. Install app was built before M8, at the owner's request ([M12](m12-settings-and-import.md#built-ahead-install-app)) |
| 5 Money rules | M5, used by M7 to M12 |
| 6 Architecture | M1, M3, and each milestone for its tables and routes |
| 6 Scheduled job | M8 daily money, M15 notices |
| 6 Offline, Notifications | M16, M15 |
| 7 Quality | all, and the audits in M17 |
