/**
 * Counts how much code of the built Worker runs for the first time inside a request. JavaScript is
 * compiled when it first runs, and in a new copy of the Worker that is most of the processor time of
 * a request. What runs while the Worker starts is counted apart by Cloudflare, so it belongs there.
 *
 * It is a count, so a busy computer changes nothing about it. It says nothing about milliseconds:
 * those come from the test Worker, see docs/runbooks/first-test-on-cloudflare.md.
 */
import { randomBytes, timingSafeEqual } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { Session } from "node:inspector/promises"
import { registerHooks } from "node:module"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"

/** KB of code. A tenth to a quarter above what they were when this was written, and at least 1.5. */
const budgets = {
  "access/state": 20,
  "access/unlock/start": 4.3,
  "access/unlock/finish": 8,
  "money/lists": 2.8,
  "money/save-account": 11,
  "money/save-entry": 1.5,
  "money/confirm-statement": 1.5,
  "money/reopen-bill": 1.5,
  "money/pay-bill": 1.5,
  "money/check-balance": 3.9,
  "timeline/save-item": 7,
  "timeline/money-snapshot": 1.5,
  home: 1.5,
  "money/month": 1.5,
  "money/history": 1.5,
  "money/account": 1.5,
  "money/category": 1.5,
  "decisions/put-off": 1.5,
  "money/late-charges": 1.5,
  "timeline/settle": 1.5,
  "timeline/end-item": 1.6,
  "timeline/log-use": 1.5,
  "settings/start-export": 1.5,
  "settings/export-page": 1.5,
  "scheduled run": 9.2,
}

/** @typedef {{ route: string, KB: number }} Row */

/**
 * @param {Row[]} rows
 * @param {Record<string, number>} allowed
 * @returns {string[]} one sentence for each problem
 */
export const problemsIn = (rows, allowed = budgets) =>
  Object.entries(allowed).flatMap(([route, budget]) => {
    const row = rows.find((one) => one.route === route)
    if (row === undefined) return [`${route} was not measured.`]
    return row.KB > budget
      ? [
          `${route} runs ${row.KB.toFixed(1)} KB of code for the first time, over ${budget}. ` +
            "Let it run while the Worker starts, in makeStores or runAhead.",
        ]
      : []
  })

/**
 * The part of D1 that the app uses, on a database in memory.
 * @param {string} migrations
 */
function openDatabase(migrations) {
  const database = new DatabaseSync(":memory:")
  const files = readdirSync(migrations).filter((file) => file.endsWith(".sql"))
  for (const file of files.sort()) database.exec(readFileSync(join(migrations, file), "utf8"))

  /** @param {string} sql @param {import("node:sqlite").SQLInputValue[]} values */
  function statement(sql, values) {
    const run = (asArrays = false) => {
      const prepared = database.prepare(sql)
      prepared.setReturnArrays(asArrays)
      const results = prepared.all(...values)
      return { results, success: true, meta: {} }
    }
    return {
      bind: (/** @type {typeof values} */ ...given) => statement(sql, given),
      raw: () => Promise.resolve(run(true).results),
      all: () => Promise.resolve(run()),
      run,
    }
  }
  return {
    prepare: (/** @type {string} */ sql) => statement(sql, []),
    batch: (/** @type {ReturnType<typeof statement>[]} */ statements) => {
      database.exec("BEGIN")
      const results = statements.map(({ run }) => run())
      database.exec("COMMIT")
      return Promise.resolve(results)
    },
  }
}

const origin = "http://localhost:8787"

/**
 * @typedef {object} Worker
 * @property {(request: Request, env: object) => Promise<Response>} fetch
 * @property {(controller: object, env: object) => Promise<void>} scheduled
 */

/**
 * What is read of an answer. Each route has only some of it.
 * @typedef {object} Answer
 * @property {string} code
 * @property {string} challenge
 * @property {string} today
 * @property {{ id: string, name: string, behaviour: string }[]} types
 * @property {{ id: string, kind: string }[]} categories
 * @property {{ bills: { statementDate: string }[] }[]} cards
 * @property {{ account: { id: string }, balance: number }[]} accounts
 */

/**
 * @typedef {(challenge: string) => Promise<object>} Sign
 * @typedef {{ makeAuthenticator: (origin: string) => Promise<{ add: Sign, use: Sign }> }} FingerprintReader
 */

/** A browser that keeps cookies, on whichever copy of the Worker it is sent to. @param {object} env */
function makeBrowser(env) {
  /** @type {Map<string, string>} */
  const cookies = new Map()
  /**
   * @param {Worker} worker
   * @param {string} route
   * @param {object} [input] nothing for a route that reads
   */
  return async (worker, route, input) => {
    const cookie = Array.from(cookies, (one) => one.join("=")).join("; ")
    const request = new Request(`${origin}/api/${route}`, {
      method: input === undefined ? "GET" : "POST",
      headers: { origin, cookie },
      ...(input !== undefined && { body: JSON.stringify(input) }),
    })
    const response = await worker.fetch(request, env)
    for (const one of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(one) ?? []
      cookies.set(name, value)
    }
    /** @type {unknown} */
    const json = await response.json()
    const body = /** @type {Answer} */ (json)
    if (response.status !== 200) throw new Error(`${route} answered ${body.code}`)
    return body
  }
}

/**
 * What `cloudflare:workers` gives the bundle. Empty while a copy starts, as when Cloudflare checks a
 * new version.
 * @type {{ DB?: object }}
 */
const bindings = {}

/** Lets Node load the bundle, and the tests' stand-in for a fingerprint reader. */
function setUpModules() {
  Object.assign(globalThis, { bindings })
  registerHooks({
    resolve(name, context, next) {
      if (name === "cloudflare:workers") {
        const url = "data:text/javascript,export const env = globalThis.bindings"
        return { url, shortCircuit: true }
      }
      // TypeScript names a file of ours without its ending.
      const isOurs =
        !context.parentURL?.includes("node_modules") && /^\.{1,2}\/.*\/[^.]+$/.test(name)
      return next(isOurs ? `${name}.ts` : name, context)
    },
  })
  Object.assign(crypto.subtle, { timingSafeEqual })
  // Zod asks for it, and then does without `new Function`, as on Cloudflare.
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Cloudflare-Workers" } })
}

/**
 * Starts a copy of the Worker as Cloudflare does: neither bindings nor random values before the
 * first request.
 * @param {string} url
 * @param {{ DB: object }} env
 * @returns {Promise<Worker>}
 */
async function start(url, { DB }) {
  delete bindings.DB
  const refuse = () => {
    throw new Error("Cloudflare allows no random values while a Worker starts")
  }
  Object.assign(crypto, { randomUUID: refuse, getRandomValues: refuse })
  try {
    /** @type {unknown} */
    const bundle = await import(url)
    return /** @type {{ default: Worker }} */ (bundle).default
  } finally {
    bindings.DB = DB
    // Takes the refusals away again. The real ones are not on the object itself.
    Reflect.deleteProperty(crypto, "randomUUID")
    Reflect.deleteProperty(crypto, "getRandomValues")
  }
}

/** @param {string} url */
async function startCounting(url) {
  const session = new Session()
  session.connect()
  await session.post("Profiler.enable")
  await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: false })
  const known = new Set()

  /** The KB of the functions that ran for the first time since the last call, without those inside them. */
  return async () => {
    const { result } = await session.post("Profiler.takePreciseCoverage")
    const ran = result
      .filter((script) => script.url === url)
      .flatMap(({ functions }) => functions.flatMap(({ ranges }) => ranges.slice(0, 1)))
      .filter(({ count }) => count > 0)
      .filter(({ startOffset, endOffset }) => !known.has(`${startOffset} ${endOffset}`))
      .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)
    let size = 0
    let end = 0
    for (const { startOffset, endOffset } of ran) {
      known.add(`${startOffset} ${endOffset}`)
      size += Math.max(0, endOffset - Math.max(startOffset, end))
      end = Math.max(end, endOffset)
    }
    return size / 1000
  }
}

/**
 * Opens the app as its owner does each day, on a copy of the Worker that has only just started.
 * @param {{ bundle: string, migrations: string }} paths
 * @returns {Promise<Row[]>}
 */
export async function measure({ bundle, migrations }) {
  setUpModules()
  // By its address, as it has the types of the runtime of Workers, which are not those of this file.
  /** @type {unknown} */
  const stand = await import(new URL("../tests/worker/authenticator.ts", import.meta.url).href)
  const finger = await /** @type {FingerprintReader} */ (stand).makeAuthenticator(origin)
  const code = "TEST TEST TEST TEST"
  const env = {
    DB: openDatabase(migrations),
    HMAC_KEY: randomBytes(32).toString("hex"),
    SET_UP_CODE: code,
    ENVIRONMENT: "production",
    APP_ORIGIN: origin,
  }
  const send = makeBrowser(env)
  const url = pathToFileURL(resolve(bundle)).href

  const other = await start(`${url}?other`, env)
  const { challenge } = await send(other, "access/set-up/start", { code })
  const answer = await finger.add(challenge)
  await send(other, "access/set-up/finish", { answer, name: "Phone", timeZone: "Asia/Kolkata" })
  const fresh = await send(other, "access/fresh/start", {})
  await send(other, "access/fresh/finish", { answer: await finger.use(fresh.challenge) })
  await send(other, "access/set-pin", { pin: "482915" })
  await send(other, "access/lock", {})

  const count = await startCounting(`${url}?new`)
  const worker = await start(`${url}?new`, env)
  await count()
  /** @type {Row[]} */
  const rows = []
  /** @param {string} route @param {object} [input] */
  const step = async (route, input) => {
    const body = await send(worker, route, input)
    rows.push({ route: route.replace(/\?.*/, ""), KB: await count() })
    return body
  }

  await step("access/state")
  const unlock = await step("access/unlock/start", {})
  await step("access/unlock/finish", { answer: await finger.use(unlock.challenge) })
  const { types, categories } = await step("money/lists")
  const type = types.find(({ name }) => name === "Cash")
  const category = categories.find(({ kind }) => kind === "out")
  const accountId = crypto.randomUUID()
  await step("money/save-account", {
    ...{ id: accountId, version: 0, name: "Wallet", colour: "teal", opening: 1_000_00 },
    ...{ typeId: type?.id, behaviour: type?.behaviour, details: { counts: true } },
  })
  const { today } = await send(worker, "money/entries")
  await count()
  await step("money/save-entry", {
    ...{ id: crypto.randomUUID(), version: 0, kind: "out", amount: 570_00, date: today, note: "" },
    ...{ accountId, toAccountId: null, beforeCheck: false, toBeforeCheck: false },
    categoryId: category?.id,
  })
  const itemId = crypto.randomUUID()
  await step("timeline/save-item", {
    ...{ id: itemId, version: 0, entryKind: "out", label: "bill", name: "Internet" },
    ...{ accountId, toAccountId: null, amount: 500_00, categoryId: category?.id },
    ...{ rule: { repeats: "month", every: 1, day: Number(today.slice(8)) }, startsOn: today },
    ...{ isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
  })
  // With something in it, as the figures of an empty app run next to nothing.
  await step("timeline/money-snapshot")
  await step("home")
  await step("money/month")
  await step("money/history?months=6")
  await step(`money/account?id=${accountId}`)
  await step(`money/category?id=${category?.id}`)
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10)
  const asked = { key: `income:${itemId}:${today}`, until: tomorrow, amount: null }
  await step("decisions/put-off", { cards: [asked] })
  await step("timeline/settle", {
    ...{ itemId, date: today, result: "paid" },
    entry: {
      ...{ id: crypto.randomUUID(), version: 0, kind: "out", amount: 512_00, date: today },
      ...{ accountId, toAccountId: null, note: "", categoryId: category?.id },
      ...{ beforeCheck: false, toBeforeCheck: false },
    },
  })
  const cardId = crypto.randomUUID()
  const cards = types.find(({ behaviour }) => behaviour === "card")
  await send(worker, "money/save-account", {
    ...{ id: cardId, version: 0, name: "Card", colour: "ink", opening: 3_000_00 },
    ...{ typeId: cards?.id, behaviour: "card" },
    details: { statementDay: 20, dueDay: 8, paidFromId: accountId, limit: null, billed: 3_000_00 },
  })
  const { cards: known } = await send(worker, "timeline/money-snapshot")
  const bill = { cardId, statementDate: known[0]?.bills.at(-1)?.statementDate }
  await count()
  await step(
    `money/late-charges?${new URLSearchParams({ ...bill, statementDate: bill.statementDate ?? "" })}`,
  )
  await step("money/confirm-statement", {
    ...{ accountId: cardId, statementDate: bill.statementDate, amount: 3_100_00, nextBill: [] },
  })
  await step("money/reopen-bill", bill)
  await step("money/pay-bill", {
    ...bill,
    entry: {
      ...{ id: crypto.randomUUID(), version: 0, kind: "move", amount: 3_000_00, date: today },
      ...{ accountId, toAccountId: cardId, note: "", categoryId: null },
      ...{ beforeCheck: false, toBeforeCheck: false },
    },
  })
  await step("timeline/end-item", { id: itemId, version: 1 })
  const filmsId = crypto.randomUUID()
  await send(worker, "timeline/save-item", {
    ...{ id: filmsId, version: 0, entryKind: "out", label: "subscription", name: "Films" },
    ...{ accountId, toAccountId: null, amount: 649_00, categoryId: category?.id },
    ...{ rule: { repeats: "month", every: 1, day: Number(today.slice(8)) }, startsOn: today },
    ...{ isMainIncome: false, trialEnds: null, tracksUse: true, cancelUrl: null },
  })
  const daysSinceMonday = (new Date(today).getUTCDay() + 6) % 7
  const monday = new Date(Date.parse(today) - daysSinceMonday * 86_400_000)
  await count()
  await step("timeline/log-use", {
    ...{ itemId: filmsId, weekOf: monday.toISOString().slice(0, 10), count: 1, version: 0 },
  })
  // Exactly what the app shows, so that nothing but the subscription of today is spoken of.
  const { accounts } = await send(worker, "timeline/money-snapshot")
  const shown = accounts.find(({ account }) => account.id === accountId)?.balance
  await count()
  await step("money/check-balance", {
    ...{ id: crypto.randomUUID(), accountId, date: today, missedWithdrawal: null },
    ...{ amount: shown, expected: shown },
    rows: [
      {
        ...{ key: `${filmsId} ${today}`, change: -649_00, was: false, happened: true },
        ...{ otherId: null, beforeOther: null },
      },
    ],
  })

  const again = await send(worker, "access/fresh/start", {})
  await send(worker, "access/fresh/finish", { answer: await finger.use(again.challenge) })
  await count()
  await step("settings/start-export", {})
  await step("settings/export-page?table=transactions")

  // On a copy of its own, as the run is often the first thing that a new copy does. By then the
  // subscription was due and the card has another bill.
  const countJob = await startCounting(`${url}?job`)
  const jobs = await start(`${url}?job`, env)
  await countJob()
  const later = new Date(Date.now() + 40 * 86_400_000).toISOString()
  await jobs.scheduled({}, { ...env, ENVIRONMENT: "test", FIXED_NOW: later })
  rows.push({ route: "scheduled run", KB: await countJob() })
  return rows
}

if (import.meta.main) {
  const { log } = console
  // The app writes a line for each request.
  console.log = () => undefined
  const rows = await measure({
    bundle: process.argv[2] ?? ".wrangler/bundle/index.js",
    migrations: "migrations",
  })
  console.log = log
  console.table(rows.map(({ route, KB }) => ({ route, "first run, KB": Math.round(KB * 10) / 10 })))
  const problems = problemsIn(rows)
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exitCode = 1
}
