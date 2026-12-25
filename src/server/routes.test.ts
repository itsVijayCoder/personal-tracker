import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import * as sharedContracts from "@/shared/health-check"
import { dump } from "../../tests/worker/dump"
import { origin, refused, requestFor, signedIn } from "../../tests/worker/requests"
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

function routeOf(contract: AnyContract) {
  const route = routes.find((one) => nameOf(one) === nameOf(contract))
  if (route === undefined) throw new Error(`no route for ${nameOf(contract)}`)
  return route
}

let before: Awaited<ReturnType<typeof dump>>
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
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
    ])
  })
})

describe("signed out or locked", () => {
  it.each(closed)("%s", async (_, contract) => {
    const { handle } = routeOf(contract)
    // The real check. Without sessions it lets nobody in.
    await expectRefusal(
      await handle(requestFor(contract, {}), makeContainer(env)),
      401,
      "signed_out",
    )
    await expectRefusal(await handle(requestFor(contract, {}), refused("locked")), 423, "locked")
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
  const examples: Record<string, Record<string, string>> = {}

  it.each(reads)("%s changes nothing", async (name, contract) => {
    const response = await routeOf(contract).handle(
      requestFor(contract, examples[name] ?? {}),
      signedIn(),
    )
    expect(response.status).toBe(200)
    expect(await dump()).toEqual(before)
  })
})
