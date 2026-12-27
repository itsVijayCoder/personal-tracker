import { describe, expect, it } from "vitest"
import type { CardBill } from "../../src/modules/money/domain"
import { openOccurrences } from "../../src/modules/timeline/domain"
import {
  accountRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startTypes,
} from "../fixtures/lists"
import { contextOf } from "../helpers/context"
import { billSets, today } from "./bill-sets"
import { moneyWorlds, refusal } from "./money-worlds"

// Another one in every run. A failure names it, so that it can be put here to look for the cause.
const seed = Math.floor(Math.random() * 2 ** 31)
const sets = await billSets(200, seed)

/** What a bill says, whatever else its checks carry. */
const said = ({ countedFrom, checkedSince, atDue, ...bill }: CardBill) => ({
  ...{ accountId: bill.accountId, statementDate: bill.statementDate, dueDate: bill.dueDate },
  ...{
    amount: bill.amount,
    payments: bill.payments.map(({ id, amount }) => [id, amount].join()).sort(),
    confirmed: bill.confirmed,
    reopened: bill.reopened,
  },
  countedFrom: countedFrom && [countedFrom.date, countedFrom.checkedAt, countedFrom.amount],
  checkedSince: checkedSince
    .map(({ check, left }) => [check.checkedAt, left] as const)
    .sort(([a], [b]) => a - b),
  atDue: atDue && [atDue.check.checkedAt, atDue.balance],
})

describe.each(moneyWorlds)("in %s", (_, open) => {
  it("random cards have the bills of the rules", async () => {
    const app = await open({
      accountTypes: startTypes,
      accounts: sets.flatMap(({ accounts }) => accounts),
      balanceChecks: sets.flatMap(({ checks }) => checks),
      transactions: sets.flatMap(({ entries }) => entries),
      cardStatements: sets.flatMap(({ statements }) => statements),
    })
    const { bills } = await app.snapshot()
    const byCard = Map.groupBy(bills, ({ accountId }) => accountId)
    const wrong = sets.flatMap(({ accounts, expected, ...given }) => {
      const [found, right] = [byCard.get(accounts[1]?.id ?? "") ?? [], expected]
      const isSame = JSON.stringify(found.map(said)) === JSON.stringify(right.map(said))
      return isSame ? [] : [{ found: found.map(said), right: right.map(said), given }]
    })
    expect(bills.length).toBeGreaterThan(200)
    // The first one says enough.
    expect(wrong.slice(0, 1), `seed ${String(seed)}`).toEqual([])
  })

  it("an item comes with its open dates, and without its settled past", async () => {
    const days = ["2026-06-05", "2026-07-05", "2026-08-05", "2026-09-05", "2026-10-05"] as const
    const app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 25_000_00)],
      items: [itemRow("Rent", { startsOn: "2026-06-05" })],
      transactions: days.map((date) => entryRow(`Rent paid ${date}`, { itemId: idOf("Rent") })),
      settlements: days.map((date, index) =>
        date === "2026-07-05"
          ? settlementRow("Rent", date, { result: "reopened" })
          : settlementRow("Rent", date, { pastSettled: index !== 2 }),
      ),
    })
    const { items } = await app.snapshot()
    expect(items).toHaveLength(1)
    const [state] = items
    if (state === undefined) throw new Error("no item")
    expect(state.settlements.map(({ date }) => date).sort()).toEqual(["2026-07-05", "2026-10-05"])
    expect(openOccurrences(state, today, "2027-01-05").map(({ due }) => due)).toEqual([
      ...["2026-07-05", "2026-11-05", "2026-12-05", "2027-01-05"],
    ])
  })

  it("two devices that settle one date at the same moment leave one settlement and one entry", async () => {
    const app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      items: [itemRow("Rent")],
    })
    const context = contextOf({ revision: await app.revision() })
    const settle = (device: string) => {
      const row = entryRow(device, { itemId: idOf("Rent") })
      const settlement = settlementRow("Rent", "2026-12-05", { transactionId: row.id })
      return app.commit.commit(
        [
          { op: "insert", table: "transactions", row },
          { op: "insert", table: "settlements", row: { ...settlement, id: idOf(`by ${device}`) } },
        ],
        { label: "Rent", undo: true },
        context,
      )
    }
    const said = await Promise.all([refusal(settle("phone")), refusal(settle("laptop"))])
    expect(said.toSorted()).toEqual(["Could not save just now.", "stored"])
    const [entries, settled] = [await app.rows("transactions"), await app.rows("settlements")]
    expect(entries).toHaveLength(1)
    expect(settled.map(({ transactionId }) => transactionId)).toEqual(entries.map(({ id }) => id))
  })
})
