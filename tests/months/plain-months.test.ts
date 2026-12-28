import { describe, expect, it } from "vitest"
import { accountRow, checkRow, entryRow, itemRow, settlementRow, typeOf } from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import type { StoredCheck, StoredEntry } from "../../src/modules/money/domain"
import type { Start } from "../memory/world"
import { plainHistory, plainMonth } from "./plain-months"

/* The slow answer is held to figures that were worked out by hand. */

const today = "2026-12-25"
const home = (rows: Start, monthStarts = 1) => ({ rows, monthStarts, today }) as const
const bank = (checks: StoredCheck[], transactions: StoredEntry[]) =>
  home({ accounts: [accountRow("Main bank")], balanceChecks: checks, transactions })
const endsOf = (household: ReturnType<typeof home>) =>
  plainHistory(household, 3).balances.map(({ ends }) => ends)

describe("the slow history", () => {
  it("goes back from a check to the month before it, and shows the check in its own month", () => {
    const rows = [
      entryRow("a", { date: "2026-10-20", amount: 100_00 }),
      entryRow("b", { date: "2026-11-12", amount: 30_00 }),
      entryRow("c", { date: "2026-11-20", amount: 5_00 }),
      entryRow("d", { date: "2026-12-02", amount: 7_00 }),
    ]
    const checks = [
      checkRow("Main bank", 1_000_00, { date: "2026-09-10" }),
      // 130 were spent since, so 20 are missing.
      checkRow("Main bank", 850_00, { date: "2026-11-15" }),
    ]
    // October: 850 and the 30 of November. November: 850 less 5. Now: 7 less.
    expect(endsOf(bank(checks, rows))).toEqual([[1_000_00, 880_00, 845_00, 838_00]])
  })

  it("knows nothing before the first check of an account", () => {
    const checks = [checkRow("Main bank", 500_00, { date: "2026-11-15" })]
    const rows = [entryRow("old", { date: "2026-10-20", amount: 100_00 })]
    expect(endsOf(bank(checks, rows))).toEqual([[null, null, 500_00, 500_00]])
  })

  it("adds the interest of a loan before its payment", () => {
    const loan = accountRow("Loan", { typeId: typeOf("Loan").id })
    const household = home({
      accounts: [loan],
      balanceChecks: [checkRow("Loan", -100_000_00, { date: "2026-10-05" })],
      items: [
        itemRow("Loan payment", {
          ...{ entryKind: "move", label: "loan", toAccountId: loan.id, rateBps: 1200 },
          startsOn: "2026-10-05",
        }),
      ],
      transactions: ["2026-11-05", "2026-12-05"].map((date) =>
        entryRow(date, {
          ...{ kind: "move", toAccountId: loan.id, amount: 5_000_00 },
          date: date === "2026-11-05" ? "2026-11-05" : "2026-12-05",
        }),
      ),
    })
    // 1% of 1,00,000 is 1,000, so 96,000 are left, and of these 960 more.
    expect(endsOf(household)).toEqual([[null, -100_000_00, -96_000_00, -91_960_00]])
  })
})

describe("the slow month", () => {
  it("takes a salary for the month it was due in, and compares as many days", () => {
    const rows: Start = {
      settings: [settingsRow({ trackingSince: "2026-11-05" })],
      accounts: [accountRow("Main bank")],
      items: [itemRow("Salary", { entryKind: "in", isMainIncome: true })],
      settlements: [settlementRow("Salary", "2026-12-05")],
      transactions: [
        entryRow("Salary paid 2026-12-05", { kind: "in", date: "2026-12-03", amount: 900_00 }),
        entryRow("late", { date: "2026-11-30", amount: 40_00 }),
        entryRow("early", { date: "2026-11-25", amount: 10_00 }),
        entryRow("now", { date: "2026-12-24", amount: 42_00 }),
        entryRow("back", { date: "2026-12-24", amount: 100_00, kind: "back" }),
      ],
    }
    const found = plainMonth(home(rows, 5), today)
    expect(found).toMatchObject({
      month: { start: "2026-12-05", end: "2027-01-04" },
      ...{ hasBefore: true, hasAfter: false },
      totals: { income: 900_00, spending: -58_00, refunds: 100_00 },
      // Over 21 days.
      usualDay: Math.round(-58_00 / 21),
      // Up to 25 November.
      lastMonth: { spending: 10_00 },
    })
  })
})
