import { beforeAll, describe, expect, it } from "vitest"
import type { Entry } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { openMoney } from "../../../../tests/memory/money-app"
import { type Filled, filledIn, type MoneySnapshot } from "."

const today = "2027-01-04"
const [bank, savings, card, loan, laptop, ravi, meena] = [
  ...["Main bank", "Savings", "Everyday card", "Bike loan", "Laptop loan"].map(idOf),
  ...["Ravi", "Meena"].map(idOf),
] as [string, string, string, string, string, string, string]
const once = { rule: { repeats: "once" }, startsOn: today, amount: 600_00 } as const
const move = { entryKind: "move", label: "move" } as const
const monthly = [loan, laptop].map((id) =>
  itemRow(`Payment of ${id}`, {
    ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: id, seriesId: id },
    ...{ rateBps: 0, amount: 500_00, startsOn: "2027-01-05" },
  }),
)
const [extra, last, saved, weekly, back] = [
  itemRow("Something extra", { ...move, ...once, accountId: bank, toAccountId: loan }),
  itemRow("The last of it", { ...move, ...once, accountId: bank, toAccountId: laptop }),
  itemRow("Set aside", { ...move, ...once, accountId: bank, toAccountId: savings }),
  itemRow("To Ravi", { ...move, ...once, accountId: bank, toAccountId: ravi }),
  itemRow("Ravi pays back", { ...move, ...once, accountId: ravi, toAccountId: bank, since: 1 }),
] as const
const rent = itemRow("Rent", { ...once, entryKind: "out" })
const pay = itemRow("Pay", { ...once, entryKind: "in", label: "income" })

let facts: MoneySnapshot
beforeAll(async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      ...[accountRow("Main bank"), accountRow("Savings"), cardRow("Everyday card")],
      ...["Bike loan", "Laptop loan"].map((name) =>
        accountRow(name, { typeId: typeOf("Loan").id }),
      ),
      ...[personRow("Ravi"), personRow("Meena")],
    ],
    balanceChecks: [
      ...[checkRow("Main bank", 40_000_00), checkRow("Savings", 0)],
      ...[checkRow("Everyday card", -200_00), checkRow("Bike loan", -9_000_00)],
      ...[checkRow("Laptop loan", -100_00), checkRow("Ravi", 700_00), checkRow("Meena", 0)],
    ],
    items: [...monthly, extra, last, saved, weekly, back, rent, pay],
  })
  app.clock.today = today
  facts = await app.snapshot()
})

type Way = Pick<Entry, "kind" | "accountId" | "toAccountId">
const moved = (accountId: string, toAccountId: string): Way => ({
  ...{ kind: "move", accountId, toAccountId },
})
const by = (kind: "in" | "out" | "back", accountId: string): Way => ({
  ...{ kind, accountId, toAccountId: null },
})
const entryOf = (way: Way): Entry => ({
  ...{ id: "new", amount: 1_00, date: today, note: "", categoryId: null, goalId: null },
  ...{ beforeCheck: false, toBeforeCheck: false, enteredAt: Number.MAX_SAFE_INTEGER },
  ...{ assumed: false, itemId: null, nextBill: false, notForBill: false },
  ...way,
})
const dated = (item: { id: string }) => ({ fills: item.id, due: today }) as const
/** The payment that the app took as made on that day. */
const instead: Entry = { ...entryOf(moved(bank, savings)), id: "assumed", amount: 400_00 }

describe("an amount that the app fills in", () => {
  it.each<[string, Filled, Way, number]>([
    ["a loan", { fills: loan }, moved(bank, loan), 500_00],
    ["a loan, by a friend", { fills: loan }, moved(ravi, loan), 500_00],
    ["all that is open", { fills: ravi }, moved(ravi, bank), 700_00],
    ["a plan", { fills: back.id }, moved(ravi, savings), 600_00],
    ["a transfer", { fills: extra.id }, moved(bank, loan), 600_00],
    ["a transfer, by a friend", { fills: extra.id }, moved(ravi, loan), 600_00],
    ["a date of a transfer", dated(saved), moved(card, savings), 600_00],
    ["a date for a friend", dated(weekly), moved(savings, ravi), 600_00],
    ["a bill", dated(rent), by("out", card), 600_00],
    ["an income", dated(pay), by("in", savings), 600_00],
    ["what the app took", { ...dated(saved), instead }, moved(bank, savings), 400_00],
  ])("is that of %s", (_, filled, way, amount) => {
    expect(filledIn(facts, entryOf(way), filled)).toBe(amount)
  })

  it.each<[string, Filled, Way]>([
    ["a loan, the other way round", { fills: loan }, moved(loan, bank)],
    ["a loan, as income of it", { fills: loan }, by("in", loan)],
    ["a loan, as a refund to it", { fills: loan }, by("back", loan)],
    ["a loan, as spending from it", { fills: loan }, by("out", loan)],
    ["a card, the other way round", { fills: card }, moved(card, bank)],
    ["all that is open, the other way round", { fills: ravi }, moved(bank, ravi)],
    ["all that is open, with another friend", { fills: ravi }, moved(meena, bank)],
    ["a plan, the other way round", { fills: back.id }, moved(bank, ravi)],
    ["a plan, by another friend", { fills: back.id }, moved(meena, bank)],
    ["a plan, as an income", { fills: back.id }, by("in", ravi)],
    ["a transfer, the other way round", { fills: extra.id }, moved(loan, bank)],
    ["a transfer to somewhere else", { fills: extra.id }, moved(bank, savings)],
    ["a transfer, as an expense", { fills: extra.id }, by("out", bank)],
    ["what a friend gets, the other way round", { fills: weekly.id }, moved(ravi, bank)],
    ["what a friend gets, by another friend", { fills: weekly.id }, moved(meena, ravi)],
    ["a date of a transfer, the other way round", dated(saved), moved(savings, bank)],
    ["a date of a transfer, by a friend", dated(saved), moved(ravi, savings)],
    ["a bill, as an income", dated(rent), by("in", bank)],
    ["no date of what goes to savings", { fills: saved.id }, moved(bank, savings)],
    ["no date of what a friend gets", { fills: weekly.id }, moved(bank, ravi)],
    ["no date of a bill", { fills: rent.id }, by("out", bank)],
    ["a bill, by a friend", { fills: rent.id }, by("out", ravi)],
    ["a bill, as a refund", dated(rent), by("back", bank)],
    ["an income, as an expense", dated(pay), by("out", bank)],
    ["what the app took, elsewhere", { ...dated(saved), instead }, moved(bank, loan)],
    ["what the app took, by a friend", { ...dated(saved), instead }, moved(ravi, savings)],
    ["what is not there", { fills: "gone" }, moved(bank, loan)],
  ])("is none for %s", (_, filled, way) => {
    expect(filledIn(facts, entryOf(way), filled)).toBeNull()
  })

  it.each<[string, Filled, Way, number, number]>([
    ["a transfer", { fills: last.id }, moved(bank, laptop), 100_00, 100_00],
    ["a transfer, by a friend", { fills: last.id }, moved(ravi, laptop), 100_00, 100_00],
    ["a plan, as it was said", { fills: back.id }, moved(ravi, laptop), 100_00, 600_00],
    ["all that is open, as it is", { fills: ravi }, moved(ravi, laptop), 100_00, 700_00],
  ])("N39: is what a loan can take, today and ahead, for %s", (_, filled, way, now, ahead) => {
    expect(filledIn(facts, entryOf(way), filled)).toBe(now)
    expect(filledIn(facts, { ...entryOf(way), date: "2027-01-07" }, filled)).toBe(ahead)
  })
})
