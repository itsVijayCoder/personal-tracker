# M1 Foundation

**Vision:** the right thing is the easy thing. A wrong import, a copied block, a raw colour or personal data in a page fails on the author's computer, before anybody reviews it.

**Builds:** the project itself; one page and one API route on the real stack; the lint rules behind the architecture; shared money and date types; build checks; browser tests; the gate and CI.
**Not here:** design tokens and components (M2), tables, commit and sessions (M3, M4).
**Branch:** `feat/m01-foundation`
**Read:** [architecture](../engineering/architecture.md), [testing](../engineering/testing.md), [git workflow](../engineering/git-workflow.md), ADR 0001, 0005 and 0006; spec 6, "Running it for nothing" and "Security".
**Skills:** `nextjs`, `workers-best-practices`, `wrangler`, `typescript-best-practices`, `superpowers:test-driven-development`

## Contracts

```ts
// shared/date.ts
export type DateKey = `${number}-${number}-${number}`
export const dateKey: z.ZodType<DateKey>                       // refuses 2027-02-30
export const addDays: (date: DateKey, days: number) => DateKey
export const addMonths: (date: DateKey, months: number, day?: number) => DateKey // a day the month lacks becomes its last day
export const daysBetween: (from: DateKey, to: DateKey) => number
export const todayIn: (now: number, timeZone: string) => DateKey
export const minutesInto: (now: number, timeZone: string) => number // minutes since local midnight

// shared/money.ts
export type Paise = number                                      // always whole
export const paise: z.ZodType<Paise>
export const rupees: (amount: number) => Paise                  // rupees(1.5) is 150
export interface AmountStyle { sign: "₹" | "Rs" | "$" | "€" | ""; grouping: "indian" | "western" }
export const formatAmount: (amount: Paise, style: AmountStyle) => string

// shared/id.ts, shared/invariant.ts, shared/errors.ts, shared/contract.ts, shared/use-case.ts: see architecture.md
// platform/clock.ts
export interface Clock { now(): number }
```

`FIXED_NOW` sets the clock in the browser tests. It is read only when `ENVIRONMENT` is `test`, and the build check fails if the real configuration names it.

## Tasks

### 1. `build: set up the app with strict types, lint and format`

- `package.json` with exact versions from ADR 0006, `.node-version` (24), `pnpm-workspace.yaml` with the allowed install scripts (`esbuild`, `workerd`, `sharp`, `unrs-resolver`), `tsconfig.json`, `next.config.ts` (`output: "export"`, `reactCompiler: true`), Prettier, ESLint on `eslint-config-next` with typed rules (`no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check`), `.gitignore`, `.editorconfig`.
- `src/app/layout.tsx` and a plain start page.
- Scripts from [testing.md](../engineering/testing.md), and `dup` (jscpd) and `unused` (knip) inside `check`.
- **Done when** `pnpm install && pnpm check && pnpm build` passes in a fresh clone, and `out/` holds `index.html` and `404.html`.

### 2. `build: stop imports that break the layers`

- `eslint.config.mjs`: the import table of architecture.md, one entry per folder, through `eslint-plugin-boundaries`; only `index.ts` of another module's folder can be imported.
- Own checks, as `no-restricted-syntax` or a small local rule: `Date.now()` and `new Date()` without arguments outside `platform/clock.ts`; comparing with `"spend" | "aside" | "card" | "loan"` outside `modules/money/domain/behaviours`; raw colours (`#`, `rgb(`, `oklch(`, Tailwind's `[#...]`) in `.tsx`; `dangerouslySetInnerHTML`.
- **Tests,** `tests/architecture/layers.test.ts`, which lints small pieces of text under pretended file names: one refused and one allowed import for **each row** of the table, and one refused and one allowed case for each own check. Example: `modules/money/ui/x.tsx` importing `@/platform` is refused, importing `@/modules/timeline/domain` is allowed.

### 3. `feat(shared): add money, date and id types`

- **Tests:** `addMonths("2027-01-31", 1)` is `2027-02-28`; `addMonths("2027-02-28", 1, 31)` is `2027-03-31`; `addMonths("2028-01-31", 1)` is `2028-02-29`; `daysBetween("2026-12-31", "2027-01-01")` is 1; `todayIn(Date.UTC(2026, 11, 25, 18, 30), "Asia/Kolkata")` is `2026-12-26` and one millisecond earlier is `2026-12-25`.
- `formatAmount(rupees(100000))` is `₹1,00,000`, western `₹100,000`; `rupees(570.5)` shows `₹570.50`; `rupees(570)` shows `₹570`; minus is the real sign `−` before the currency sign; `rupees(0.1 + 0.2)` is 30.
- **Properties:** for any date and any `n`, `daysBetween(d, addDays(d, n)) === n`. `formatAmount` never loses a digit: removing everything but digits, the point and the minus gives the amount back.

### 4. `feat(server): answer a health check through one route wrapper`

- `shared/contract.ts`, `shared/errors.ts`, `server/define-route.ts` (validation, one error shape, `no-store`, a log line with route, status, reference id and time), `server/app.ts`, `server/container.ts`, `worker/index.ts`, `wrangler.jsonc` (`run_worker_first: ["/api/*"]`, `not_found_handling: "404-page"`, `preview_urls: false`, observability with our own log lines only: `invocation_logs: false`, `redact_query_string: true`, traces and issues off, D1 binding `DB` with a placeholder id), `client/api.ts` with `call(contract, input)` and `ApiError`.
- `GET /api/health` runs `SELECT 1` and answers `{ ok: true }`. Access is `open`, and until M4 every other access is refused.
- **Tests in the Workers runtime:** health is 200 with `cache-control: no-store`; an unknown `/api/x` is 404 in the error shape; a body that breaks the schema is 422 and names the field; a thrown `Error("secret detail")` gives `unexpected` with a reference id, and neither the answer nor any log line holds "secret detail" or a value from the request; the configuration has the four log settings above; a contract with access `unlocked` is refused with 401.

### 5. `build: check the built pages before they ship`

- `scripts/build-headers.mjs` writes `out/_headers`: one policy for each page with the hashes of its inline scripts, `default-src 'self'`, `connect-src 'self'`, no `unsafe-inline` for scripts, `frame-ancestors 'none'`, `nosniff`, `referrer-policy: no-referrer`, and a permissions policy that allows only `publickey-credentials-*`. Two rules never match the same address.
- `scripts/check-build.mjs` fails when: a page's first load passes 300 KB compressed; a header line passes 1,900 characters; the output holds a source map, `FIXED_NOW`, the gallery, or an amount; the Worker passes 1 MB compressed.
- **Tests:** each failure is produced once with a small made-up `out` folder.

### 6. `test: run the built app in a browser`

- `playwright.config.ts` starts `wrangler dev` on the built app with its own database folder and a free port, at 390 and 1100 wide. `tests/helpers/`: `axe.ts`, `database.ts` (a fresh state for each test), `clock.ts`.
- **Story:** the page opens, calls health through `call`, and shows that the app is running. No console errors, no policy violations, no axe findings. An unknown address shows the 404 page, and the Worker does not run for it.

### 7. `ci: run the same checks on every push`

- `scripts/check-commit-message.sh` and `.githooks/commit-msg`; `.github/workflows/check.yml` with the actions fixed to commit ids, read-only permissions, and two jobs, code and browser; `.github/pull_request_template.md`.
- `scripts/gate.sh`: refuses a dirty tree, a branch behind `origin/main` or a wrong commit message; then a clean install, `check`, `audit`, `build`, `test:e2e`; writes a receipt named after the commit into `.build/receipts` of the main checkout, which Git ignores, so that every worktree shares it; `--verify <sha>` says READY or why not. It takes a slot in the folder named by `GATE_SLOTS`, so that heavy runs on one computer wait for each other, and removes a slot only if its process is gone.
- **Tests:** good and bad commit messages from a list; the gate refuses a dirty tree and an old base, in a throwaway repository.

## Review focus

1. A page address with a trailing slash, a capital letter or a query still gets its page **and its policy** (task 6).
2. A module's `domain` that imports React through a relative path is refused as well (task 2).
3. An error thrown while reading the body does not become a 500 (task 4).
4. The date in India between midnight and 5:30 am is today, not yesterday (task 3).
5. A checkout on Linux with a clean cache passes, because the repository is public and CI is free for it (task 7).

## Done when

- `pnpm install && pnpm check && pnpm build && pnpm test:e2e` passes from a fresh clone.
- Each rule in the import table has a test that fails when the rule is removed.
- `wrangler deploy --dry-run` succeeds with a real build. Nothing was deployed.
