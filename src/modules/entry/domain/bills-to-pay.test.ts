import { describe, expect, it } from "vitest"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  startCategories,
  startTypes,
} from "../../../../tests/fixtures/lists"
import { bank, card } from "../../../../tests/fixtures/money"
import { bill, holds, snapshot, today } from "../../../../tests/fixtures/timeline"
import { openMoney } from "../../../../tests/memory/money-app"
import { newId } from "@/shared/id"
import { billsToPay, draftToPay } from "./bills-to-pay"
import { withDebt } from "./draft"
import { sendingOf } from "./sending"

const owing = (owed: number, ...bills: ReturnType<typeof bill>[]) =>
  snapshot({ accounts: [holds(bank, 38_400_00), holds(card, -owed)], bills })

describe("billsToPay", () => {
  it("has the bill of a card with what is left on it", () => {
    expect(billsToPay(owing(3_000_00, bill({ paid: 1_000_00 })))).toEqual([
      {
        ...{ cardId: card.id, name: card.name, paidFromId: bank.id },
        ...{ statementDate: "2026-12-20", dueDate: "2027-01-08", left: 2_000_00 },
      },
    ])
  })

  it("has the account that pays this bill, whichever pays the next ones", () => {
    const own = bill()
    const [only] = own.bills
    if (only === undefined) throw new Error("no bill")
    const fromCash = { ...own, bills: [{ ...only, paidFromId: "cash" }] }
    expect(billsToPay(owing(3_000_00, fromCash))).toMatchObject([{ paidFromId: "cash" }])
  })

  it("has nothing once a card owes nothing", () => {
    expect(billsToPay(owing(0, bill()))).toEqual([])
  })

  it("has one bill for a card, with what an older one still lacked", () => {
    const older = bill({ statementDate: "2026-11-20", dueDate: "2026-12-08", reopened: true })
    const newer = bill({ amount: 5_000_00 })
    const both = {
      ...{ ...older, bills: [...older.bills, ...newer.bills] },
      looks: [...older.looks, ...newer.looks],
    }
    expect(billsToPay(owing(5_000_00, both))).toMatchObject([
      { dueDate: "2027-01-08", left: 5_000_00 },
    ])
  })

  it("has none for a bill that the app takes as paid", () => {
    const passed = bill({ statementDate: "2026-12-01", dueDate: "2026-12-10" })
    expect(billsToPay(owing(0, passed))).toEqual([])
  })
})

it("pays the whole bill from the account that usually does", async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
    balanceChecks: [
      checkRow("Main bank", 20_000_00),
      checkRow("Everyday card", -1_801_00, { date: "2026-12-10" }),
    ],
    categories: startCategories,
  })
  const [lists, facts] = [await app.lists(), await app.snapshot()]
  const [one] = billsToPay(facts)
  if (one === undefined) throw new Error("no bill")
  const draft = withDebt(draftToPay(one, { id: newId(), today }), { lists, snapshot: facts })
  const sent = sendingOf(draft, lists, facts)
  expect(sent).toMatchObject({
    as: "pay-bill",
    input: {
      ...{ cardId: idOf("Everyday card"), statementDate: "2026-12-20" },
      entry: { kind: "move", amount: 1_801_00, accountId: idOf("Main bank"), date: today },
    },
  })
  if (sent.as === "pay-bill") await app.payBill(sent.input)
  expect(billsToPay(await app.snapshot())).toEqual([])
})
