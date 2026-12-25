# Personal tracker

A private web app for one person: money first, then health, ideas and documents that expire. It looks 30 days ahead and says what is safe to spend, so its worst mistake is a confident number that is wrong.

Next.js as fixed pages, a Hono API on one Cloudflare Worker, D1 with Drizzle, shadcn on Base UI. **This repository is public.**

## Before you change anything

| Work | Read first |
|---|---|
| Any milestone | its file in `docs/plan/`, and `docs/plan/README.md` "For the builder" |
| What the app must do, in any case of doubt | `docs/superpowers/specs/2026-12-25-personal-tracker-design.md`, the section the plan names |
| Any code: where it goes, what it may import, the fixed contracts | `docs/engineering/architecture.md` |
| Any screen, component, colour, text or movement | `docs/engineering/ui.md`, and the prototype in `docs/design/prototype.html`, opened in a browser |
| Tables, migrations, queries | `docs/engineering/data.md` |
| Sign-in, routes, input, logs, storage on the device | `docs/engineering/security.md` |
| Tests | `docs/engineering/testing.md` |
| Commits, pull requests, merging | `docs/engineering/git-workflow.md` |
| A new package, or changing a contract | `docs/adr/README.md` |

## Rules that protect the owner

- Money is whole paise. Every calculation lives in a `domain` folder, and `effect(entry)` is the only place that says what an entry does.
- If a figure cannot be known, say so. Never show zero, an old value or a guess in its place.
- Every change to data goes through `commit`, once for each use case, and can be undone where the spec says so.
- Every route goes through `defineRoute` with a contract. The server decides, the page only shows.
- It costs nothing. No paid plan, service, package or trial, and nothing that could send a bill.
- No secret, real name, bank, amount, address or email in code, tests, commits or pull requests. Test people are Ravi and Meena.
- Logs hold names of routes, ids, statuses and times.
- The app's web address appears only in `wrangler.jsonc`.

## Commands

`package.json` lists every script. `pnpm check` passes before each commit. `pnpm gate` passes before a merge.

## Ask the owner first

Deploying, creating or changing anything on Cloudflare, running a migration on a remote database, a package that neither the plan nor ADR 0006 names, a visual idea that is not in the design, deleting data or branches, rewriting history that is on `main`.

## Skills

Use these when they are installed. This file and `docs/` win when a skill disagrees.

| Work | Skill |
|---|---|
| New behaviour or a fix | `superpowers:test-driven-development` |
| A failure you cannot explain yet | `superpowers:systematic-debugging` |
| shadcn components | `shadcn` |
| Components and their props | `vercel-composition-patterns` |
| Next.js | `nextjs` |
| Movement and gestures | `emil-design-eng`, `apple-design` |
| Accessibility | `better-accessibility` |
| Workers, Wrangler, D1 | `workers-best-practices`, `wrangler` |
| Input | `zod` |
| Sign-in and permissions | `security` |
| Charts | `dataviz` |

Advice that does not fit here: server components for data, Server Actions, route handlers, Cache Components, `next/image` optimisation, vinext and OpenNext (pages are fixed files), spinners, hand-written `memo`.
