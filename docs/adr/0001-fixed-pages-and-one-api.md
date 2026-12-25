# 0001 Fixed pages from Next.js, and one small API on a Worker

Accepted, 25 December 2026

## Context

The app must cost nothing, on Cloudflare, with Next.js. The free plan allows 10 ms of processor time for each request, and server rendering with sign-in often needs more. Files are served free and without limit.

## Decision

`output: "export"` turns the interface into fixed files. A Hono app answers `/api/*` in the same Worker. `run_worker_first` lists only `/api/*`, and an unknown address gets a fixed 404 page.

## Consequences

- A page can never leak data, because none contains any. There is no cache to get wrong.
- Server components run only while building. Server Actions, route handlers, middleware and `next/image` optimisation are not available.
- Ids travel in the query (`/money/account?id=`), and figures arrive after unlock.
- If the interface ever needs data in the first response, look at this again.
