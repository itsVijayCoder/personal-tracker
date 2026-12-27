import { beforeEach, describe, expect, it } from "vitest"
import { project } from "../../src/modules/timeline/domain"
import {
  accountRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/* Christmas Day 2026 is a Friday, and its week began on the 21st. */

const thisWeek = "2026-12-21"
const about = {
  label: "subscription",
  tracksUse: true,
  categoryId: categoryOf("Subscriptions").id,
} as const
const film = itemRow("Films", {
  ...{ ...about, amount: 649_00, cancelUrl: "https://films.example/cancel" },
  ...{ rule: { repeats: "month", every: 1, day: 9 }, startsOn: "2027-01-09" },
})
const paper = itemRow("Paper", {
  ...{ ...about, amount: 1_200_00, tracksUse: false },
  ...{ rule: { repeats: "year", every: 1, day: 5 }, startsOn: "2027-01-05" },
})
const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank")],
  balanceChecks: [checkRow("Main bank", 20_000_00)],
  categories: startCategories,
  items: [film, paper],
}

describe.each(moneyWorlds)("the use of a subscription, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const log = (
    count: number,
    version = count - 1,
    weekOf: typeof thisWeek | "2026-12-28" = thisWeek,
  ) => app.logUse({ itemId: film.id, weekOf, count, version })
  const uses = async (id = film.id) => (await app.snapshot()).details[id]?.uses

  it("counts for the week that it happened in, Monday to Sunday", async () => {
    await log(1)
    app.clock.today = "2026-12-27"
    await log(2)
    app.clock.today = "2026-12-28"
    await log(1, 0, "2026-12-28")
    expect(await uses()).toEqual([
      { weekOf: "2026-12-28", count: 1, version: 1 },
      { weekOf: thisWeek, count: 2, version: 2 },
    ])
  })

  it("can be undone", async () => {
    await log(1)
    await app.undo(await log(2))
    expect(await uses()).toMatchObject([{ count: 1 }])
  })

  it("counts once when the answer was lost and it is sent again", async () => {
    await log(1)
    expect(await log(1)).toEqual({ changeId: null })
    expect(await uses()).toMatchObject([{ count: 1, version: 1 }])
  })

  it("refuses a count from a device that has not seen the last one", async () => {
    await log(1)
    await log(2)
    expect(await refusal(log(1, 0))).toMatch(/changed/i)
    expect(await uses()).toMatchObject([{ count: 2 }])
  })

  it("goes on through a new price", async () => {
    await log(1)
    app.clock.today = "2027-01-10"
    await app.assumeBills()
    const { id, version, entryKind, accountId, name, categoryId, rule, cancelUrl } = film
    await app.saveItem({
      ...{ id, version, entryKind, label: "subscription", accountId, toAccountId: null, name },
      ...{ amount: 749_00, categoryId, rule, startsOn: "2027-02-09", isMainIncome: false },
      ...{ trialEnds: null, tracksUse: true, cancelUrl },
    })
    const { items } = await app.snapshot()
    const now = items.find(({ item }) => item.amount === 749_00)
    expect(now?.item.id).not.toBe(film.id)
    expect(await uses(now?.item.id)).toMatchObject([{ weekOf: thisWeek, count: 1 }])
    await app.logUse({
      ...{ itemId: now?.item.id ?? "", weekOf: "2027-01-04", count: 4, version: 0 },
    })
    expect(await uses(now?.item.id)).toHaveLength(2)
  })

  it("is not counted for what is always on, for a bill, or for a week to come", async () => {
    expect(await refusal(app.logUse({ ...first, itemId: paper.id }))).toBe(
      "The use of Paper is not counted.",
    )
    expect(await refusal(log(1, 0, "2026-12-28"))).toBe("This week is still to come.")
    expect(await refusal(app.logUse({ ...first, itemId: idOf("nothing") }))).toMatch(/deleted/)
  })
  const first = { weekOf: thisWeek, count: 1, version: 0 } as const

  it("a yearly price leaves in full on its day", async () => {
    const days = project(await app.snapshot(), 30)
    const [before, on] = ["2027-01-04", "2027-01-05"].map(
      (date) => days.find((day) => day.date === date)?.balance ?? 0,
    )
    expect((before ?? 0) - (on ?? 0)).toBe(1_200_00)
  })
})
