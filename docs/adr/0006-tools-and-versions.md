# 0006 Tools and versions

Accepted, 25 December 2026

## Context

Versions were chosen from what is current and what works together, tried in a small project on the same day.

## Decision

| Tool | Version | Note |
|---|---|---|
| Node | 24 | Long-term support |
| pnpm | 12 | Exact versions, install scripts only for listed packages |
| Next.js, React | 16.5, 19.3 | Static export, React Compiler on |
| TypeScript | 6.0 | 7 is out, but `typescript-eslint` and `eslint-config-next` stop below 6.1 |
| Hono, Zod | 5.0, 4.6 | |
| Drizzle | orm 0.45, kit 0.31 | 1.0 is still a beta |
| SimpleWebAuthn | 14 | |
| TanStack Query, Zustand, Motion | 5, 5, 15 | |
| shadcn on Base UI, Tailwind | 4.24, 1.10, 4.3 | shadcn's own two helpers come with it: `cn` 0.5 and `class-variance-authority` 0.7 |
| Vitest with `@cloudflare/vitest-plugin` | 5.1, 1.13 | The older `vitest-pool-workers` stops at Vitest 4. `@vitest/browser-playwright`, part of Vitest, runs the tests of components in a browser. |
| Playwright, axe, fast-check | 1.66, 4.14, 5.0 | |
| ESLint, `eslint-plugin-boundaries`, Prettier | 10, 7.4, 3.10 | |
| knip, jscpd | 6, 5 | Unused and copied code |
| Wrangler | 4.177 | Cloudflare now suggests its new `cf` tool for new projects. Wrangler is supported, and its test plugin is what we use. |

A new package needs a reason that the platform or a listed tool cannot cover. The ones a milestone names are agreed. Others get a line here.

## Consequences

- Upgrades are their own `build:` pull request, never part of a feature.
- TypeScript 7 comes in when the lint tools support it.
