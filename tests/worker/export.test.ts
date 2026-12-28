import { env } from "cloudflare:workers"
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core"
import { is } from "drizzle-orm"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { accessContracts } from "../../src/modules/access/domain"
import { moneyContracts } from "../../src/modules/money/domain"
import {
  asJson,
  ownTables,
  type OwnTable,
  settingsContracts,
} from "../../src/modules/settings/domain"
import { gatherCopy } from "../../src/modules/settings/ui/gather-copy"
import { tables } from "../../src/platform/database/tables"
import * as accessTables from "../../src/platform/database/schema/access"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { settingsRow } from "../fixtures/settings"
import { categoryOf, idOf } from "../fixtures/lists"
import { openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { dump } from "./dump"
import { forgetEverybody, Phone } from "./phone"
import { inD1 } from "./money-worlds"
import { origin } from "./requests"

const { exportPage, startExport } = settingsContracts

/** Tables that no copy has, and why. A new table of the database goes here or into `ownTables`. */
const leftOut = {
  owner: "sign-in",
  passkeys: "sign-in",
  devices: "sign-in",
  grants: "sign-in",
  pins: "sign-in",
  recovery_codes: "sign-in",
  used_once: "sign-in",
  changes: "what can be undone",
  data_state: "counts changes",
  commit_guard: "always empty",
  quiet_jobs: "what the scheduled run has to do",
}

const start: Start = { ...twoMonths, settings: [settingsRow({ trackingSince: trackedSince })] }

let phone: Phone
/** Changes something as another device would, while a copy is read. */
let others: Awaited<ReturnType<typeof inD1>>

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  others = await inD1(start)
  phone = await Phone.new()
  await phone.setUp()
  phone.cookies.delete("__Host-grant")
})

/** Bought on Christmas Day by somebody else in the house. */
const buy = async (note: string) => {
  const { body } = await phone.send(moneyContracts.saveEntry, {
    ...{ id: crypto.randomUUID(), version: 0, kind: "out", amount: 100_00, date: "2026-12-25" },
    ...{ accountId: idOf("Cash"), toAccountId: null, note, categoryId: categoryOf("Food").id },
    ...{ beforeCheck: false, toBeforeCheck: false },
  })
  expect(body).toHaveProperty("changeId")
}
const allow = async () => {
  await phone.confirm()
  expect((await phone.send(startExport, {})).status).toBe(200)
}
const firstPage = () => phone.send(exportPage, { table: "accounts" })

describe("the lists of tables", () => {
  it("name every table of the database once, as one that is copied or as one that is not", async () => {
    const copied = ownTables.map((name) => getTableConfig(tables[name]).name)
    expect([...copied, ...Object.keys(leftOut)].sort()).toEqual(Object.keys(await dump()).sort())
  })

  it("copy nothing of how somebody signs in", () => {
    const own: readonly string[] = ownTables.map((name) => getTableConfig(tables[name]).name)
    const ofAccess = Object.values(accessTables)
      .filter((one) => is(one, SQLiteTable))
      .map((one) => getTableConfig(one).name)
    expect(ofAccess.length).toBeGreaterThan(5)
    expect(ofAccess.filter((name) => own.includes(name))).toEqual([])
  })
})

describe("the permission", () => {
  it("needs a fresh check, and spends it", async () => {
    expect((await phone.send(startExport, {})).body).toMatchObject({ code: "needs_fresh" })
    expect((await firstPage()).body).toMatchObject({ code: "needs_fresh" })
    await phone.confirm()
    const fresh = phone.cookies.get("__Host-grant") ?? ""
    // The check alone shows nothing yet.
    expect((await firstPage()).body).toMatchObject({ code: "needs_fresh" })
    const { status, body, cookies } = await phone.send(startExport, {})
    expect([status, body]).toEqual([200, { ok: true }])
    expect(cookies).toEqual([expect.stringMatching(/^__Host-grant=.*Max-Age=600;.*HttpOnly/)])
    phone.cookies.set("__Host-grant", fresh)
    expect((await phone.send(startExport, {})).body).toMatchObject({ code: "needs_fresh" })
    expect((await firstPage()).body).toMatchObject({ code: "needs_fresh" })
  })

  it("is good for any number of pages, on this device, for ten minutes", async () => {
    await allow()
    for (let page = 0; page < 5; page++) expect((await firstPage()).status).toBe(200)

    const laptop = await Phone.new(phone.fingerprint)
    await laptop.signIn()
    laptop.cookies.set("__Host-grant", phone.cookies.get("__Host-grant") ?? "")
    expect((await laptop.send(exportPage, { table: "accounts" })).body).toMatchObject({
      code: "needs_fresh",
    })

    // Somebody is there all the time, so the app does not lock.
    const halfMinute = async () => {
      phone.now += 30_000
      await phone.send(accessContracts.touch, { sinceTouch: 0 })
    }
    for (let times = 0; times < 19; times++) await halfMinute()
    expect((await firstPage()).status).toBe(200)
    await halfMinute()
    expect((await firstPage()).body).toMatchObject({ code: "needs_fresh" })
  })

  it("changes nothing else: it is no fresh check", async () => {
    await allow()
    expect((await phone.send(accessContracts.setPin, { pin: "482915" })).body).toMatchObject({
      code: "needs_fresh",
    })
    expect((await phone.send(startExport, {})).body).toMatchObject({ code: "needs_fresh" })
  })

  it("ends with a lock, and when the device is signed out while a page is on its way", async () => {
    await allow()
    await phone.send(accessContracts.lock, {})
    expect((await firstPage()).body).toMatchObject({ code: "locked" })
    await phone.unlock()
    phone.interrupt("settings", "exportPage", () => env.DB.prepare("DELETE FROM grants").run())
    expect((await firstPage()).body).toMatchObject({ code: "needs_fresh" })
  })
})

describe("a page", () => {
  it("is of one table, and names its state", async () => {
    await allow()
    const { body } = await firstPage()
    expect(body.rows).toHaveLength(twoMonths.accounts.length)
    expect(body.next).toBeNull()
    expect(body.revision).toBe(await others.revision())
  })

  it("of another state is refused, without its rows", async () => {
    await allow()
    const { revision } = (await firstPage()).body
    await buy("Milk")
    const { status, body } = await phone.send(exportPage, { table: "transactions", revision })
    expect([status, body.code]).toEqual([409, "conflict"])
    expect(body).not.toHaveProperty("rows")
  })

  it("is refused also when it was let in before the change, and read after it", async () => {
    await allow()
    const { revision } = (await firstPage()).body
    phone.interrupt("settings", "exportPage", () => buy("Milk"))
    const { body } = await phone.send(exportPage, { table: "transactions", revision })
    expect(body.code).toBe("conflict")
  })

  it("is not of a table that is not the owner's", async () => {
    await allow()
    for (const table of ["devices", "changes", "nothing"]) {
      const answer = await phone.send(exportPage, { table: table as OwnTable })
      expect(answer.body).toMatchObject({ code: "invalid" })
    }
  })
})

describe("a copy", () => {
  /** The browser's own code, with the routes in place of the network. */
  const gather = (between: (request: number) => Promise<unknown> = () => Promise.resolve()) => {
    let requests = 0
    vi.stubGlobal("fetch", async (address: string) => {
      await between(requests++)
      const url = new URL(address, origin)
      const { status, body } = await phone.send(
        exportPage,
        Object.fromEntries(url.searchParams) as { table: OwnTable },
      )
      return Response.json(body, { status })
    })
    const copy = gatherCopy(ownTables, new AbortController().signal)
    return copy.finally(() => vi.unstubAllGlobals())
  }
  const readBack = (text: string) => (JSON.parse(text) as { tables: Start }).tables
  const balancesOf = async (app: Awaited<ReturnType<typeof inD1>>) => {
    const { accounts, people } = await app.lists()
    return [...accounts, ...people].map(({ name, balance }) => [name, balance])
  }

  it("has every record, can be read back, and has the same balances", async () => {
    await allow()
    await buy('Milk, "fresh"\r\nand 🥚, =2+2')
    const text = asJson(await gather(), phone.now)
    const back = readBack(text)
    for (const name of ownTables) {
      const there = await others.rows(name)
      const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)
      expect([...(back[name] ?? [])].sort(byId), name).toEqual([...there].sort(byId))
    }
    expect(back.transactions?.length).toBeGreaterThan(50)

    const balances = await balancesOf(await openMoney(back))
    expect(balances).toEqual(await balancesOf(others))
    expect(balances.length).toBeGreaterThan(5)
  })

  it("holds no secret, no session, no push address and nothing to undo", async () => {
    await allow()
    await buy("Milk")
    const text = asJson(await gather(), phone.now)
    const all = await dump()
    const secret = [...(all.devices ?? []), ...(all.passkeys ?? []), ...(all.grants ?? [])].flatMap(
      (row) => {
        const { id, token_hash, credential_id, public_key } = row as Record<string, string>
        return [id, token_hash, credential_id, public_key].filter((one) => one !== undefined)
      },
    )
    expect(secret.length).toBeGreaterThan(5)
    expect(secret.filter((one) => text.includes(one))).toEqual([])
    const [change] = (all.changes ?? []) as { id: string; label: string }[]
    expect(text).not.toContain(change?.id ?? "no change")
  })

  it("starts again after an entry in between, without the finger, and has the new state", async () => {
    await allow()
    let changed = 0
    const copy = await gather(async (request) => {
      if (request !== ownTables.length - 1) return
      changed++
      await buy("Milk")
    })
    expect(changed).toBe(1)
    const back = readBack(asJson(copy, 0))
    expect(back.transactions?.some(({ note }) => note === "Milk")).toBe(true)
    expect(back.transactions).toHaveLength((await others.rows("transactions")).length)
    expect(await balancesOf(await openMoney(back))).toEqual(await balancesOf(others))
  })

  it("starts again also after an entry between letting the last page in and reading it", async () => {
    await allow()
    let changed = 0
    const copy = await gather((request) => {
      if (request === ownTables.length - 1) {
        phone.interrupt("settings", "exportPage", async () => {
          changed++
          await buy("Milk")
        })
      }
      return Promise.resolve()
    })
    expect(changed).toBe(1)
    expect(copy.transactions).toHaveLength((await others.rows("transactions")).length)
    expect(copy.transactions.some(({ note }) => note === "Milk")).toBe(true)
  })

  it("is not offered when the data does not stop changing", async () => {
    await allow()
    let starts = 0
    const never = gather(async (request) => {
      if (request % 2 === 0) starts++
      else await buy(`Milk ${String(request)}`)
    })
    await expect(never).rejects.toThrow("Something is still changing your data.")
    // The first time and three more.
    expect(starts).toBe(4)
  })
})
