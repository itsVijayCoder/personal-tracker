import { describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { today } from "../../../../tests/fixtures/timeline"
import { openMoney } from "../../../../tests/memory/money-app"
import { newId } from "@/shared/id"
import { cashToExplain, draftOfCashOut } from "./cash-out"
import { missing } from "./draft"

const cash = (name: string, position: number) =>
  accountRow(name, { position, typeId: typeOf("Cash").id })
const nothing = ["Cash", "Cash at home", "Everyday card", "Old bank", "Main bank", "Savings"]
const holding = async (figures: Record<string, number>, usual = "Main bank") => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      cash("Cash", 0),
      cash("Cash at home", 1),
      cardRow("Everyday card", { position: 2 }),
      accountRow("Old bank", { position: 3 }),
      accountRow("Main bank", { position: 4 }),
      accountRow("Savings", { position: 5, typeId: typeOf("Savings").id }),
    ],
    balanceChecks: nothing.map((name) => checkRow(name, figures[name] ?? 0)),
    categories: startCategories,
    settings: [settingsRow({ payAccountId: idOf(usual), incomeAccountId: idOf("Main bank") })],
  })
  return app.lists()
}
const names = (lists: MoneyLists) =>
  cashToExplain(lists).map(({ account, missing }) => [account.name, missing])

describe("cash below zero", () => {
  it("is every own cash account that shows less than nothing", async () => {
    const lists = await holding({ Cash: -480_00, "Cash at home": 0, "Main bank": -5_00 })
    expect(names(lists)).toEqual([["Cash", 480_00]])
  })

  it.each([
    ["the usual one", "Old bank", "Old bank"],
    ["that of income when a card is the usual one", "Everyday card", "Main bank"],
    ["that of income when cash is the usual one", "Cash", "Main bank"],
  ])("came out of %s", async (_, usual, from) => {
    const lists = await holding({ Cash: -480_00 }, usual)
    const [short] = cashToExplain(lists)
    if (short === undefined) throw new Error("not short")
    const draft = draftOfCashOut(short, lists, { id: newId(), today })
    expect(draft).toMatchObject({
      ...{ mode: "move", accountId: idOf(from), toAccountId: idOf("Cash"), date: today },
      ...{ keypad: { written: "480" }, filled: true },
    })
    expect(missing(draft, lists, today)).toBeNull()
  })
})
