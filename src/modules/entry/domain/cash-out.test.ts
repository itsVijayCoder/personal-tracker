import { describe, expect, it } from "vitest"
import { moneyContracts, type MoneyLists } from "@/modules/money/domain"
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
import { missing, newDraft, reduceDraft } from "./draft"
import { withDebt } from "./fill-in"
import { sendingOf } from "./sending"
import { shortcutsIn } from "./shortcuts"

const cash = (name: string, position: number) =>
  accountRow(name, { position, typeId: typeOf("Cash").id })
const nothing = ["Cash", "Cash at home", "Everyday card", "Old bank", "Main bank", "Savings"]
const opened = async (figures: Record<string, number>, usual = "Main bank") =>
  openMoney({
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
const holding = async (...given: Parameters<typeof opened>) => (await opened(...given)).lists()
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

it("A61: moves what cash or a card lacks, however little that is", async () => {
  const app = await opened({ Cash: -50, "Everyday card": -30, "Main bank": 100_00 })
  const [lists, snapshot] = [await app.lists(), await app.snapshot()]
  const [short] = cashToExplain(lists)
  const shortcut = shortcutsIn(lists, snapshot).find(({ kind }) => kind === "pay")
  if (short === undefined || shortcut === undefined) throw new Error("nothing is short")
  const { today } = snapshot
  const empty = newDraft({ id: newId(), mode: "move", today }, lists)
  for (const draft of [
    draftOfCashOut(short, lists, { id: newId(), today }),
    reduceDraft(empty, { do: "shortcut", shortcut }, lists),
  ]) {
    const filled = withDebt(draft, { lists, snapshot })
    expect(missing(filled, lists, today)).toBeNull()
    const { input } = sendingOf(filled, lists, snapshot)
    await app.saveEntry(moneyContracts.saveEntry.input.parse(input))
  }
  for (const [name, balance] of [
    ["Cash", 0],
    ["Everyday card", 0],
    ["Main bank", 99_20],
  ] as const)
    expect(await app.account(name)).toMatchObject({ balance })
})
