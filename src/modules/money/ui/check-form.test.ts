import { describe, expect, it } from "vitest"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { bank, card, cash } from "../../../../tests/fixtures/money"
import {
  bill,
  holds,
  once,
  open,
  salary,
  snapshot,
  today,
} from "../../../../tests/fixtures/timeline"
import { type CheckDraft, checkForm, startCheck } from "./check-form"

const now = Date.parse("2026-12-25T06:30:00Z")
const electricity = once(today, { id: "power", name: "Electricity", amount: 1_200_00 })
const facts = (change: Parameters<typeof snapshot>[0] = {}): MoneySnapshot =>
  snapshot({
    accounts: [holds(bank, 20_000_00, "2026-12-20")],
    items: open(electricity),
    ...change,
  })
const about = { accountId: bank.id, owes: false }
const id = "00000000-0000-4000-8000-000000000001"
const form = (change: Partial<CheckDraft>, on = facts(), of = about) =>
  checkForm(on, of, { ...startCheck(id), ...change }, now)
const planned = `power ${today}`
/** An answer is about the row as it was shown. */
const key = `${planned} -120000 none`

describe("the sheet for the real figure of an account", () => {
  it("shows what is planned around today, with what the app believes, before anything is typed", () => {
    const { expected, rows, problem, input } = form({})
    expect(expected).toBe(20_000_00)
    expect(rows).toEqual([
      {
        ...{ key, of: "date", name: "Electricity", due: today, amount: 1_200_00 },
        ...{ comesIn: false, answer: false, other: null },
      },
    ])
    expect(problem).toBe("Enter an amount, or 0.")
    expect(input).toBeNull()
  })

  it("chooses nothing where the figure speaks against it, and waits", () => {
    const asked = form({ figure: "18,800" })
    expect(asked.rows[0]?.answer).toBeNull()
    expect(asked).toMatchObject({ problem: null, gap: null, input: null })
  })

  it("says what is left over once it is answered", () => {
    expect(form({ figure: "18800", happened: { [key]: true } }).gap).toBe(0)
    expect(form({ figure: "18800", happened: { [key]: false } }).gap).toBe(-1_200_00)
    // Too little to be the bill, so what the app believes stands.
    expect(form({ figure: "19900" })).toMatchObject({ gap: -100_00, input: { amount: 19_900_00 } })
  })

  it("keeps an answer while another figure is typed", () => {
    const happened = { [key]: true }
    expect(form({ figure: "1", happened }).rows[0]?.answer).toBe(true)
    expect(form({ figure: "20000", happened }).rows[0]?.answer).toBe(true)
  })

  it("reads what is owed as below zero", () => {
    const accounts = [holds(bank, 20_000_00, "2026-12-20"), holds(card, -3_500_00, "2026-12-20")]
    const on = facts({ accounts, items: [], bills: [bill()] })
    const asked = form({ figure: "500" }, on, { accountId: card.id, owes: true })
    expect(asked.rows).toMatchObject([{ of: "bill", comesIn: true, answer: null }])
    const { input } = form({ figure: "500", happened: { [asked.rows[0]?.key ?? ""]: true } }, on, {
      ...{ accountId: card.id, owes: true },
    })
    expect(input).toMatchObject({ amount: -500_00 })
  })

  it("asks about the other account only once the answer changes something", () => {
    const toCash = once(today, {
      ...{ id: "atm", name: "Cash for the week", amount: 2_000_00 },
      ...{ entryKind: "move", label: "move", toAccountId: cash.id },
    })
    const accounts = [holds(bank, 20_000_00, "2026-12-20"), holds(cash, 2_100_00)]
    const on = facts({ accounts, items: open(toCash) })
    const row = `atm ${today} -200000 ${cash.id}`
    expect(form({ figure: "18000" }, on).rows[0]?.other).toBeNull()
    const said = { figure: "18000", happened: { [row]: true } }
    expect(form(said, on).rows[0]?.other).toEqual({ name: "Cash", before: false })
    expect(form({ ...said, before: { [row]: true } }, on).input?.rows).toMatchObject([
      { beforeOther: true },
    ])
  })

  it("offers the withdrawal after the answers, and takes it only when somebody says so", () => {
    const accounts = [holds(bank, 20_000_00, "2026-12-20"), holds(cash, -500_00, "2026-12-20")]
    const said = { figure: "18000", happened: { [key]: true } }
    const on = facts({ accounts })
    expect(form(said, on)).toMatchObject({
      ...{ offered: { name: "Cash", amount: 800_00 }, gap: -800_00 },
      input: { missedWithdrawal: null },
    })
    const withdrawal = { yes: true, accountId: cash.id, amount: 800_00 }
    expect(form({ ...said, withdrawal }, on)).toMatchObject({
      ...{ gap: 0, input: { missedWithdrawal: { accountId: cash.id, amount: 800_00 } } },
      offered: { answer: true },
    })
    // Another figure is another withdrawal. Nobody has said yes to that one.
    expect(form({ ...said, withdrawal, figure: "17000" }, on)).toMatchObject({
      ...{ input: null, gap: null, offered: { amount: 1_800_00, answer: null, mustAnswer: true } },
    })
    // No stays no, and nothing is asked once nothing is missing.
    const no = { ...withdrawal, yes: false }
    expect(form({ ...said, withdrawal: no, figure: "17000" }, on)).toMatchObject({
      ...{ input: { missedWithdrawal: null }, offered: { answer: false } },
    })
    expect(form({ ...said, withdrawal, figure: "18800" }, on)).toMatchObject({
      ...{ input: { missedWithdrawal: null }, offered: null },
    })
  })

  it("asks again about a row that has become another one", () => {
    const said = { figure: "18800", happened: { [key]: true } }
    const dearer = once(today, { id: "power", name: "Electricity", amount: 1_300_00 })
    expect(form(said, facts({ items: open(dearer) })).rows[0]?.answer).toBeNull()
  })

  it("asks about the other account also when the clock of this device is behind", () => {
    const accounts = [holds(bank, 20_000_00, today), holds(card, -3_000_00, "2026-12-20")]
    const checked = accounts.map((one) =>
      one.account.id === bank.id ? { ...one, check: { ...one.check, checkedAt: now + 5 } } : one,
    )
    const on = facts({ accounts: checked, items: [], bills: [bill({ amount: 3_000_00 })] })
    const ofCard = { accountId: card.id, owes: true }
    const [row] = form({ figure: "0" }, on, ofCard).rows
    const happened = { [row?.key ?? ""]: true }
    const answered = form({ figure: "0", happened }, on, ofCard)
    expect(answered.rows[0]?.other).toEqual({ name: "Main bank", before: false })
    expect(answered.input).not.toBeNull()
  })

  it("brings a salary that is still to come only when the figure can be one", () => {
    const on = facts({ items: open(salary({ startsOn: "2026-12-27", rule: { repeats: "once" } })) })
    expect(form({ figure: "20100" }, on).rows).toEqual([])
    expect(form({ figure: "100000" }, on).rows).toMatchObject([{ comesIn: true, answer: null }])
  })

  it("says what is wrong with a figure", () => {
    expect(form({ figure: "12.345" }).problem).toBe("Enter an amount, or 0.")
    expect(form({ figure: "99999999999" }).problem).toMatch(/or less/)
    expect(form({ figure: "0", happened: { [key]: true } }).input).toMatchObject({ amount: 0 })
  })
})
