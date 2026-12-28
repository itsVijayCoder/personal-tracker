import { env } from "cloudflare:workers"
import { newId } from "@/shared/id"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import * as sharedContracts from "@/shared/health-check"
import { accessContracts } from "@/modules/access/domain"
import { dump } from "../../tests/worker/dump"
import { forgetEverybody, Phone } from "../../tests/worker/phone"
import { origin, requestFor, signedIn } from "../../tests/worker/requests"
import { routes } from "./app"
import { makeContainer } from "./container"

/* What security.md promises for every route. A new contract is in here as soon as it is declared. */

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { eager: true }) => Record<string, Record<string, unknown>>
  }
}

type AnyContract = Contract<z.ZodType, unknown>
const isContract = (value: unknown): value is AnyContract =>
  typeof value === "object" && value !== null && "access" in value && "path" in value

const domains = Object.values(
  import.meta.glob("/src/modules/*/domain/index.ts", { eager: true }),
).flatMap((domain) => Object.values(domain))

/** Every contract that a module gives to the rest of the app, found by looking for them. */
const contracts = [
  ...Object.values(sharedContracts),
  ...domains.flatMap((exported): unknown[] =>
    typeof exported === "object" && exported !== null ? Object.values(exported) : [],
  ),
].filter(isContract)

const nameOf = ({ method, path }: Pick<AnyContract, "method" | "path">) => `${method} ${path}`
const byName = (all: AnyContract[]) => all.map((one) => [nameOf(one), one] as const)
const writes = byName(contracts.filter(({ method }) => method === "POST"))
const reads = byName(contracts.filter(({ method }) => method === "GET"))
const closed = byName(contracts.filter(({ access }) => access !== "open"))
const behindTheLock = closed.filter(([, { access }]) => access !== "device")

function routeOf(contract: AnyContract) {
  const route = routes.find((one) => nameOf(one) === nameOf(contract))
  if (route === undefined) throw new Error(`no route for ${nameOf(contract)}`)
  return route
}

let before: Awaited<ReturnType<typeof dump>>
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  before = await dump()
})

/** The request is refused with this code and leaves every table as it was. */
async function expectRefusal(response: Response, status: number, code: string) {
  expect(response.status).toBe(status)
  expect(response.headers.get("cache-control")).toBe("no-store")
  expect(await response.json()).toMatchObject({ code })
  expect(await dump()).toEqual(before)
}

describe("the routes", () => {
  it("are the contracts, one for each", () => {
    expect(contracts.length).toBeGreaterThan(1)
    expect(routes.map(nameOf).sort()).toEqual(contracts.map(nameOf).sort())
    expect(new Set(routes.map(nameOf)).size).toBe(routes.length)
  })

  it("are for an unlocked device, all but these", () => {
    const others = contracts.filter(({ access }) => access !== "unlocked")
    expect(others.map((one) => `${nameOf(one)}: ${one.access}`)).toEqual([
      "GET /api/health: open",
      "GET /api/access/state: open",
      "POST /api/access/set-up/start: open",
      "POST /api/access/set-up/finish: open",
      "POST /api/access/sign-in/start: open",
      "POST /api/access/sign-in/finish: open",
      "POST /api/access/recover/start: open",
      "POST /api/access/recover/finish: open",
      "POST /api/access/unlock/start: device",
      "POST /api/access/unlock/finish: device",
      "POST /api/access/unlock-pin: device",
      "POST /api/access/lock: device",
      "POST /api/access/sign-out: device",
      "POST /api/access/set-pin: fresh",
      "POST /api/access/add-passkey: fresh",
      "POST /api/access/remove-passkey: fresh",
      "POST /api/access/new-codes: fresh",
      "POST /api/settings/start-export: fresh",
    ])
  })
})

describe("a real device", () => {
  let phone: Phone

  beforeEach(async () => {
    phone = await Phone.new()
    await phone.setUp()
  })

  async function expectNothing(contract: AnyContract, status: number, code: string) {
    before = await dump()
    const answer = await phone.send(contract, {})
    expect(answer).toMatchObject({ status, body: { code }, cookies: [] })
    expect(await dump()).toEqual(before)
  }

  it.each(closed)("that is signed out gets nothing from %s", async (_, contract) => {
    const token = phone.cookies.get("__Host-session") ?? ""
    await phone.send(accessContracts.signOut, {})
    await expectNothing(contract, 401, "signed_out")
    // Nor with the token that it had, or with one that was never given out.
    for (const old of [token, "A".repeat(43)]) {
      phone.cookies.set("__Host-session", old)
      await expectNothing(contract, 401, "signed_out")
    }
  })

  it.each(closed)("that was away for 90 days gets nothing from %s", async (_, contract) => {
    phone.now += 90 * 24 * 60 * 60_000
    await expectNothing(contract, 401, "signed_out")
  })

  it.each(behindTheLock)("that is locked gets nothing from %s", async (_, contract) => {
    await phone.send(accessContracts.lock, {})
    await expectNothing(contract, 423, "locked")
  })

  it.each(behindTheLock)("that nobody touched gets nothing from %s", async (_, contract) => {
    phone.now += 5 * 60_000
    await expectNothing(contract, 423, "locked")
  })
})

describe("an open device without a fresh check", () => {
  const sensitive = byName(contracts.filter(({ access }) => access === "fresh"))

  it.each(sensitive)("gets nothing from %s", async (_, contract) => {
    const phone = await Phone.new()
    await phone.setUp()
    phone.cookies.delete("__Host-grant")
    before = await dump()
    const answer = await phone.send(contract, {})
    expect(answer).toMatchObject({ status: 403, body: { code: "needs_fresh" }, cookies: [] })
    expect(await dump()).toEqual(before)
  })
})

describe("a stranger", () => {
  const madeUp = {
    id: "AAAA",
    rawId: "AAAA",
    type: "public-key",
    response: {
      clientDataJSON: "AAAA",
      attestationObject: "AAAA",
      authenticatorData: "AAAA",
      signature: "AAAA",
    },
  }
  /** What a stranger could send that gets as far as the use case. An open route needs one here. */
  const tries: Record<string, unknown> = {
    "GET /api/health": {},
    "GET /api/access/state": {},
    "POST /api/access/set-up/start": { code: "2222 2222 2222 2222" },
    "POST /api/access/set-up/finish": { answer: madeUp, name: "x", timeZone: "UTC" },
    "POST /api/access/sign-in/start": {},
    "POST /api/access/sign-in/finish": { answer: madeUp, name: "x" },
    "POST /api/access/recover/start": { code: "2222 2222 2222 2222" },
    "POST /api/access/recover/finish": { answer: madeUp, name: "x" },
  }
  const open = byName(contracts.filter(({ access }) => access === "open"))

  it.each(open)("cannot write a row with %s", async (name, contract) => {
    const request = requestFor(contract, tries[name])
    const response = await routeOf(contract).handle(request, makeContainer(env))
    expect(await response.json()).not.toMatchObject({ code: "invalid" })
    expect(response.headers.getSetCookie()).toEqual([])
    expect(await dump()).toEqual(before)
  })
})

describe("a write", () => {
  it.each(writes)("%s comes from a page of the app only", async (_, contract) => {
    const { handle } = routeOf(contract)
    const strangers: Record<string, string>[] = [
      {},
      { origin: "null" },
      { origin: "https://elsewhere.test" },
      { origin: `${origin}.elsewhere.test` },
      { origin: `${origin}/` },
      { origin: "", referer: `${origin}/` },
    ]
    for (const headers of strangers) {
      const request = requestFor(contract, {}, headers)
      await expectRefusal(await handle(request, signedIn()), 403, "wrong_origin")
    }
  })

  it.each(writes)("%s refuses a broken body and one that is too large", async (_, contract) => {
    const { handle } = routeOf(contract)
    const broken = requestFor(contract, '{"half":')
    await expectRefusal(await handle(broken, signedIn()), 422, "invalid")
    const large = requestFor(contract, { text: "x".repeat(contract.maxBytes ?? 100_000) })
    await expectRefusal(await handle(large, signedIn()), 413, "too_large")
  })
})

describe("a read", () => {
  /** What to ask, for those that need to be asked something. */
  const examples: Record<string, Record<string, string>> = {
    "GET /api/money/account": { id: newId() },
    "GET /api/money/category": { id: newId() },
    "GET /api/money/entry": { id: newId() },
    "GET /api/money/late-charges": { cardId: newId(), statementDate: "2026-12-20" },
    "GET /api/settings/export-page": { table: "accounts" },
  }

  const answers: Record<string, number> = {
    // They are about one thing, and nothing is there yet.
    "GET /api/money/account": 404,
    "GET /api/money/category": 404,
    // Being unlocked is not enough.
    "GET /api/settings/export-page": 403,
  }

  it.each(reads)("%s changes nothing", async (name, contract) => {
    const response = await routeOf(contract).handle(
      requestFor(contract, examples[name] ?? {}),
      signedIn(),
    )
    expect(response.status).toBe(answers[name] ?? 200)
    expect(await dump()).toEqual(before)
  })
})
