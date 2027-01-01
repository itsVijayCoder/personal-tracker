import type { DateKey } from "../../src/shared/date"
import type { Start } from "../memory/world"
import { categoryOf, checkRow, entryRow, idOf } from "./lists"

/**
 * The everyday card as most are: in use for months, and every bill of it paid. So the app took the
 * last ones as paid. Since then something was bought that is on the bill of December.
 */
export const cardInUse = (
  owed: number,
): Required<Pick<Start, "balanceChecks" | "transactions">> => ({
  balanceChecks: [checkRow("Everyday card", 0, { date: "2026-09-21", checkedAt: 1 })],
  transactions: (
    [
      ["2026-10-05", 1_000_00],
      ["2026-11-05", 2_000_00],
      ["2026-12-05", owed],
    ] as const
  )
    .filter(([, amount]) => amount > 0)
    .map(([date, amount]) =>
      entryRow(`Bought on ${date}`, {
        ...{ accountId: idOf("Everyday card"), amount, date, enteredAt: 2 },
        categoryId: categoryOf("Food").id,
      }),
    ),
})
/** The same card, looked at for the first time a few days ago. */
export const cardSinceCheck = (
  owed: number,
  date: DateKey = "2026-12-05",
): Required<Pick<Start, "balanceChecks" | "transactions">> => ({
  balanceChecks: [checkRow("Everyday card", 0 - owed, { date, checkedAt: 1 })],
  transactions: [],
})
