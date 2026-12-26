import { beforeEach, describe, expect, it } from "vitest"
import type { EntryInput } from "../../src/modules/money/domain"
import { openOccurrences, safeToSpend, type SaveItemInput } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  idOf,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/* Christmas Day 2026, with ₹50,000 in the main bank, checked yesterday. */

const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [checkRow("Main bank", 50_000_00), checkRow("Everyday card", 0)],
  categories: startCategories,
}
const today = "2026-12-25"

const entry: EntryInput = {
  ...{ id: idOf("Rent"), version: 0, kind: "out", accountId: bank, toAccountId: null },
  ...{ amount: 22_000_00, date: today, note: "Rent", categoryId: categoryOf("House").id },
  ...{ beforeCheck: false, toBeforeCheck: false },
}
/** Rent of ₹22,000 on the 25th, paid today for the first time. */
const rent = (change: Partial<SaveItemInput> = {}): SaveItemInput => ({
  ...{ id: idOf("Rent"), version: 0, entryKind: "out", label: "bill", name: "Rent" },
  ...{ accountId: bank, toAccountId: null, amount: 22_000_00 },
  ...{ categoryId: categoryOf("House").id, rule: { repeats: "month", every: 1, day: 25 } },
  ...{ startsOn: "2027-01-25", isMainIncome: false, trialEnds: null },
  ...{ tracksUse: false, cancelUrl: null, entry },
  ...change,
})

describe.each(moneyWorlds)("something planned on the Add screen, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const balance = async (name = "Main bank") => (await app.account(name)).balance
  const ahead = async (until: DateKey) =>
    (await app.snapshot()).items.flatMap((state) =>
      openOccurrences(state, today, until).map(({ due }) => due),
    )

  it("that repeats stores today's entry, and the item from its next date on", async () => {
    const saved = await app.saveItem(rent())
    expect(saved.balances).toEqual([{ accountId: bank, balance: 28_000_00 }])
    expect(await balance()).toBe(28_000_00)
    expect(await app.rows("transactions")).toMatchObject([
      { id: entry.id, date: today, amount: 22_000_00, itemId: null, assumed: false },
    ])
    expect(await app.rows("items")).toMatchObject([{ name: "Rent", startsOn: "2027-01-25" }])
    // Today's is paid, so only the ones to come are open.
    expect(await ahead("2027-02-28")).toEqual(["2027-01-25", "2027-02-25"])

    // Undo takes back both.
    await app.undo(saved)
    expect(await balance()).toBe(50_000_00)
    expect(await app.rows("items")).toEqual([])
  })

  it("with a date ahead changes no balance, and is in the figures from its day on", async () => {
    const before = safeToSpend(await app.snapshot())
    const once = { rule: { repeats: "once" }, startsOn: "2027-01-03", entry: undefined } as const
    expect(await app.saveItem(rent(once))).toMatchObject({ balances: [] })
    expect(await balance()).toBe(50_000_00)
    expect(await app.rows("transactions")).toEqual([])
    expect(await ahead("2027-01-31")).toEqual(["2027-01-03"])
    expect(safeToSpend(await app.snapshot()).raw).toBe(before.raw - 22_000_00)
  })

  it("on the 31st happens in every month", async () => {
    app.clock.today = "2027-01-31"
    const rule = { repeats: "month", every: 1, day: 31 } as const
    await app.saveItem(
      rent({ rule, startsOn: "2027-02-28", entry: { ...entry, date: "2027-01-31" } }),
    )
    expect(await ahead("2027-06-30")).toEqual([
      ...(["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30"] as const),
    ])
  })

  it("can be a transfer that repeats", async () => {
    const sides = { accountId: bank, toAccountId: card, categoryId: null }
    const move = { ...entry, ...sides, kind: "move", note: "" } as const
    await app.saveItem(
      rent({ ...sides, entryKind: "move", label: "move", name: "Card", entry: move }),
    )
    expect(await balance()).toBe(28_000_00)
    expect(await balance("Everyday card")).toBe(22_000_00)
  })

  it("that is sent twice is there once", async () => {
    await app.saveItem(rent())
    expect(await app.saveItem(rent())).toMatchObject({ changeId: null })
    expect(await balance()).toBe(28_000_00)
    expect(await app.rows("items")).toHaveLength(1)
  })

  it("that is sent again with something else is refused, and not said to be stored", async () => {
    await app.saveItem(rent())
    const told = "This was saved already. Change it under Bills and subscriptions."
    expect(await refusal(app.saveItem(rent({ amount: 23_000_00 })))).toBe(told)
    expect(await refusal(app.saveItem(rent({ entry: undefined })))).toBe("stored")
  })

  it("is stored whole or not at all", async () => {
    const gone = { ...entry, accountId: idOf("Nowhere") }
    expect(await refusal(app.saveItem(rent({ entry: gone })))).toBe(
      "This account is not there any more. Choose another one.",
    )
    expect(await app.rows("items")).toEqual([])
    expect(await app.rows("transactions")).toEqual([])
  })
})
