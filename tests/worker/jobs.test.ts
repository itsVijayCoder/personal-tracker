import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cardBills } from "../../src/modules/money/domain"
import { makeContainer, makeStores, type Container } from "../../src/server/container"
import { lookAfterEverything } from "../../src/server/jobs"
import { deviceRow, grantRow } from "../fixtures/access"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { inD1 } from "./money-worlds"
import { containerAt } from "./phone"
import { openTenYears } from "./ten-years"
import { watchD1 } from "./watch-d1"

/* The scheduled run on the real database, by the clock of Cloudflare, which is UTC. */

const bills = categoryOf("Bills").id
const monthly = (day: number, startsOn: `${number}-${number}-${number}`) => ({
  rule: { repeats: "month", every: 1, day } as const,
  startsOn,
  categoryId: bills,
})
const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [checkRow("Main bank", 20_000_00), checkRow("Everyday card", 0)],
  categories: startCategories,
}
const rent = itemRow("Rent", monthly(25, "2026-12-25"))
const films = itemRow("Films", {
  ...{ ...monthly(18, "2027-01-18"), label: "subscription", amount: 649_00 },
  accountId: idOf("Everyday card"),
})

const lines: { route: string; status: number }[] = []
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    lines.push(JSON.parse(line) as (typeof lines)[number])
  })
})
afterEach(() => {
  lines.length = 0
  vi.restoreAllMocks()
})

/** One run at this moment, and what became of its jobs. One that waits says nothing. */
async function runAt(moment: string, use: Container = containerAt(Date.parse(moment))) {
  lines.length = 0
  await lookAfterEverything(use)
  return lines.map(({ status }) => status)
}
const wentWell = [200, 200, 200]
/** Only what has expired is looked for each time. */
const quiet = [200]

/** The app at this moment, with a record of what goes to the database. */
const watchedAt = (moment: string) => {
  const { DB, sent, rowsRead } = watchD1()
  const now = Date.parse(moment)
  const watchedEnv = { ...env, DB }
  const use = { ...makeContainer(watchedEnv, makeStores(watchedEnv)), clock: { now: () => now } }
  return { use, sent, rowsRead }
}

const daysPaid = async (app: MoneyApp) =>
  (await app.rows("transactions"))
    .filter(({ assumed }) => assumed)
    .map(({ date, note, amount }) => [date, note, amount])
    .sort()
const everything = async (app: MoneyApp) => ({
  transactions: await app.rows("transactions"),
  settlements: await app.rows("settlements"),
  cardStatements: await app.rows("cardStatements"),
  revision: await app.revision(),
})

describe("the day of a bill", () => {
  it("ends at midnight in India, and not at midnight in UTC", async () => {
    const app = await inD1({ ...start, items: [rent] })
    // The 25th at 23:59 in India, then the 26th at 00:00 there, which is still the 25th in UTC.
    expect(await runAt("2026-12-25T18:29:59Z")).toEqual(wentWell)
    expect(await daysPaid(app)).toEqual([])
    expect(await runAt("2026-12-25T18:30:00Z")).toEqual(wentWell)
    expect(await daysPaid(app)).toEqual([["2026-12-25", "Rent", 500_00]])
  })

  it("is the one of the stored time zone, wherever the phone is", async () => {
    const settings = [settingsRow({ timeZone: "America/New_York" })]
    const app = await inD1({ ...start, settings, items: [rent] })
    // Five in the morning of the 26th in UTC is the end of the 25th in New York.
    await runAt("2026-12-26T04:59:59Z")
    expect(await daysPaid(app)).toEqual([])
    await runAt("2026-12-26T05:00:00Z")
    expect(await daysPaid(app)).toEqual([["2026-12-25", "Rent", 500_00]])
  })
})

describe("a run", () => {
  it("that comes twice changes nothing more", async () => {
    const app = await inD1({
      ...{ ...start, items: [rent] },
      transactions: [
        entryRow("Dinner", {
          ...{ accountId: idOf("Everyday card"), categoryId: bills },
          ...{ date: "2027-01-15", amount: 900_00 },
        }),
      ],
    })
    await runAt("2027-01-21T04:00:00Z")
    const after = await everything(app)
    expect(after.cardStatements).toMatchObject([{ statementDate: "2027-01-20", amount: 900_00 }])
    expect(after.transactions).toHaveLength(2)
    expect(await runAt("2027-01-21T04:00:00Z")).toEqual(wentWell)
    expect(await runAt("2027-01-21T04:30:00Z")).toEqual(quiet)
    expect(await everything(app)).toEqual(after)
  })

  it("catches up on three days that were missed, each on its own day", async () => {
    const app = await inD1({
      ...start,
      items: [
        itemRow("Internet", { ...monthly(23, "2026-12-23"), amount: 700_00 }),
        itemRow("Water", { ...monthly(24, "2026-12-24"), amount: 300_00 }),
        rent,
        itemRow("Phone", monthly(26, "2026-12-26")),
      ],
    })
    await runAt("2026-12-26T04:00:00Z")
    expect(await daysPaid(app)).toEqual([
      ["2026-12-23", "Internet", 700_00],
      ["2026-12-24", "Water", 300_00],
      ["2026-12-25", "Rent", 500_00],
    ])
    expect((await app.account("Main bank")).balance).toBe(20_000_00 - 1_500_00)
  })

  it("puts what was assumed on a card on its bill, before the bill is made", async () => {
    const app = await inD1({ ...start, items: [films] })
    await runAt("2027-01-21T04:00:00Z")
    expect(await daysPaid(app)).toEqual([["2027-01-18", "Films", 649_00]])
    expect(await app.rows("cardStatements")).toMatchObject([
      { statementDate: "2027-01-20", dueDate: "2027-02-08", amount: 649_00, confirmed: false },
    ])
  })

  it("makes the bill whole when what belongs on it took more than one run", async () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      itemRow(`Subscription ${String(index)}`, {
        ...{ ...films, name: `Subscription ${String(index)}`, amount: 100_00 },
        ...{ id: idOf(`many ${String(index)}`), seriesId: idOf(`many ${String(index)}`) },
      }),
    )
    const app = await inD1({ ...start, items: many })
    await runAt("2027-01-21T04:00:00Z")
    await runAt("2027-01-21T04:30:00Z")
    expect(await daysPaid(app)).toHaveLength(20)
    app.clock.today = "2027-01-21"
    // Nobody confirmed it, so its amount is worked out from what is on it.
    const [facts] = (await app.snapshot()).cards
    expect(facts && cardBills(facts, "2027-01-21").at(-1)).toMatchObject({
      ...{ statementDate: "2027-01-20", amount: 2_000_00 },
    })
  })

  it("leaves a bill alone that somebody has said is not paid yet", async () => {
    const app = await inD1({ ...start, items: [rent] })
    await runAt("2026-12-26T04:00:00Z")
    app.clock.today = "2026-12-26"
    await app.settle({ itemId: rent.id, date: "2026-12-25", result: "reopened" })
    const before = await everything(app)
    expect(before.transactions).toEqual([])
    await runAt("2026-12-27T04:00:00Z")
    expect(await everything(app)).toEqual(before)
  })

  it("never takes a salary as arrived", async () => {
    const salary = itemRow("Salary", {
      ...{ ...monthly(25, "2026-12-25"), entryKind: "in", label: "income", isMainIncome: true },
      categoryId: categoryOf("Salary").id,
    })
    const app = await inD1({ ...start, items: [salary] })
    await runAt("2027-02-26T04:00:00Z")
    expect(await daysPaid(app)).toEqual([])
    expect((await app.account("Main bank")).balance).toBe(20_000_00)
  })
})

describe("a quiet day", () => {
  it("is looked at once, and again when somebody has saved something", async () => {
    const app = await inD1({ ...start, items: [rent] })
    expect(await runAt("2026-12-25T04:00:00Z")).toEqual(wentWell)
    expect(await runAt("2026-12-25T04:30:00Z")).toEqual(quiet)
    await app.savePerson({ id: idOf("Meena"), name: "Meena" })
    expect(await runAt("2026-12-25T05:00:00Z")).toEqual(wentWell)
    expect(await runAt("2026-12-25T05:30:00Z")).toEqual(quiet)
    expect(await daysPaid(app)).toEqual([])
    // Midnight in India.
    expect(await runAt("2026-12-25T18:30:00Z")).toEqual(wentWell)
    expect(await daysPaid(app)).toEqual([["2026-12-25", "Rent", 500_00]])
  })

  it("costs next to nothing", async () => {
    await openTenYears()
    const moment = "2026-12-26T04:00:00Z"
    for (let run = 0; run < 3; run++) await runAt(moment)
    const { use, sent, rowsRead } = watchedAt(moment)
    expect(await runAt("", use)).toEqual(quiet)
    expect(sent.length).toBeLessThanOrEqual(12)
    expect(await rowsRead()).toBeLessThan(50)
  })
})

describe("the jobs of one run", () => {
  it("both succeed when both save something", async () => {
    const app = await inD1({ ...start, items: [films] })
    const before = await app.revision()
    expect(await runAt("2027-01-21T04:00:00Z")).toEqual(wentWell)
    expect(await app.revision()).toBe(before + 2)
  })

  it("wait for the next run when a person saves in the middle, which does the work once", async () => {
    const app = await inD1({ ...start, items: [rent] })
    const now = Date.parse("2026-12-26T04:00:00Z")
    const use = containerAt(now)
    const beaten: Container = {
      ...use,
      timeline: {
        ...use.timeline,
        assumeBills: async (input, context) => {
          app.clock.today = "2026-12-26"
          await app.savePerson({ id: idOf("Meena"), name: "Meena" })
          return use.timeline.assumeBills(input, context)
        },
      },
    }
    expect(await runAt("", beaten)).toEqual([409, 200, 200])
    expect(await daysPaid(app)).toEqual([])
    expect(await runAt("2026-12-26T04:30:00Z")).toEqual(wentWell)
    expect(await daysPaid(app)).toEqual([["2026-12-25", "Rent", 500_00]])
  })

  it("leave one entry when a person settles the same bill at the same moment", async () => {
    const app = await inD1({ ...start, items: [rent] })
    app.clock.today = "2026-12-26"
    const [statuses] = await Promise.all([
      runAt("2026-12-26T04:00:00Z"),
      app.settle({ itemId: rent.id, date: "2026-12-25", result: "paid" }).catch(() => null),
    ])
    expect(statuses.slice(1)).toEqual([200, 200])
    await runAt("2026-12-26T04:30:00Z")
    expect(await app.rows("transactions")).toHaveLength(1)
    expect(await app.rows("settlements")).toHaveLength(1)
    expect((await app.account("Main bank")).balance).toBe(19_500_00)
  })
})

describe("what has expired", () => {
  const now = Date.parse("2026-12-25T03:30:00Z")
  const minute = 60_000
  const day = 24 * 60 * minute
  const used = (kind: string, key: string, at: number) =>
    env.DB.prepare("INSERT INTO used_once VALUES (?, ?, ?)").bind(kind, key, at).run()
  const usedKeys = async () =>
    (await env.DB.prepare("SELECT key FROM used_once ORDER BY key").all<{ key: string }>()).results
      .map(({ key }) => key)
      .join(", ")
  const undoRecord = (id: string, updatedAt: number) =>
    env.DB.prepare(
      "INSERT INTO changes (id, version, updated_at, label, list, undone) VALUES (?, 1, ?, 'Tea', '[]', 0)",
    )
      .bind(id, updatedAt)
      .run()
  const undoRecords = async () =>
    (await env.DB.prepare("SELECT id FROM changes ORDER BY id").all<{ id: string }>()).results.map(
      ({ id }) => id,
    )

  it("goes, and what can still be used stays", async () => {
    const app = await inD1({
      ...start,
      devices: [
        deviceRow("old laptop", { expiresAt: now }),
        deviceRow("phone", { expiresAt: now + 1 }),
      ],
      grants: [
        grantRow({ id: "over", tokenHash: "a", expiresAt: now }),
        grantRow({ id: "open", tokenHash: "b", expiresAt: now + 1 }),
        grantRow({
          ...{ id: "of the laptop", tokenHash: "c", kind: "fresh", deviceId: "old laptop" },
          expiresAt: now + 1,
        }),
      ],
    })
    await used("grant", "over", 1)
    await used("grant", "open", 1)
    await used("challenge", "last week", now - 7 * day)
    await used("challenge", "just over", now - 5 * minute)
    await used("challenge", "still open", now - 5 * minute + 1)
    await used("recovery", "a code from last year", 1)
    await used("owner", "the owner", 1)
    await undoRecord("yesterday", now - day)
    await undoRecord("today", now - day + 1)

    expect(await runAt("", containerAt(now))).toEqual(wentWell)
    expect((await app.rows("devices")).map(({ id }) => id)).toEqual(["phone"])
    expect((await app.rows("grants")).map(({ id }) => id)).toEqual(["open"])
    // A code that was used stays used, and the app stays somebody's.
    expect(await usedKeys()).toBe("a code from last year, open, still open, the owner")
    expect(await undoRecords()).toEqual(["today"])
    // Nobody who is saving something just then has to wait for it.
    expect(await app.revision()).toBe(0)
  })

  it("goes in small parts, the rest with the next run", async () => {
    const app = await inD1({
      ...start,
      devices: Array.from({ length: 130 }, (_, index) =>
        deviceRow(`device ${String(index)}`, { expiresAt: 1 }),
      ),
    })
    await runAt("", containerAt(now))
    expect(await app.rows("devices")).toHaveLength(30)
    await runAt("", containerAt(now))
    expect(await app.rows("devices")).toHaveLength(0)
  })
})

describe("the limits of a run", () => {
  it("hold with a hundred open bills", async () => {
    const app = await inD1({
      ...start,
      items: Array.from({ length: 100 }, (_, index) =>
        itemRow(`Bill ${String(index)}`, monthly(1 + (index % 25), "2026-12-01")),
      ),
    })
    const { use, sent } = watchedAt("2026-12-26T04:00:00Z")
    expect(await runAt("", use)).toEqual(wentWell)
    expect(await daysPaid(app)).toHaveLength(15)
    // Cloudflare allows 50 for one run on the free plan.
    expect(sent.length).toBeLessThanOrEqual(40)

    for (let run = 0; run < 6; run++) await runAt("2026-12-26T04:30:00Z")
    expect(await daysPaid(app)).toHaveLength(100)
    expect((await app.account("Main bank")).balance).toBe(
      20_000_00 - 500_00 * (await countingSince(app)),
    )
  })

  /** Those up to the day of the last check of the bank were in its figure already. */
  const countingSince = async (app: MoneyApp) =>
    (await daysPaid(app)).filter(([date]) => String(date) > "2026-12-20").length

  it("hold after ten years", async () => {
    await openTenYears()
    const { use, sent, rowsRead } = watchedAt("2026-12-26T04:00:00Z")
    expect(await runAt("", use)).toEqual(wentWell)
    expect(sent.length).toBeLessThanOrEqual(40)
    // Of five million a day, for 48 runs.
    expect(await rowsRead()).toBeLessThan(6_000)
  })
})
