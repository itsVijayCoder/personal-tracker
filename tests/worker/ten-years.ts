import { env } from "cloudflare:workers"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { addMonths } from "../../src/shared/date"
import type { MoneyApp } from "../memory/money-app"
import { inD1 } from "./money-worlds"

/*
 * A database as it is after ten years of ten entries a day, with the last check a month ago. Twenty
 * bills and subscriptions were settled all the time, and the card made a bill each month. What was
 * moved to savings was for one of ten goals.
 */

export const tenYears = 36_500
/** The entry that many entries before the last one. */
export const entryBack = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`

const months = Array.from({ length: 121 }, (_, month) => month)
const goals = Array.from({ length: 10 }, (_, position) =>
  goalRow(`Goal ${String(position)}`, { position }),
)
const repeating = Array.from({ length: 20 }, (_, index) => `Bill ${String(index)}`)

export async function openTenYears(): Promise<MoneyApp> {
  const lunch = categoryRow("Lunch", { parentId: categoryOf("Food").id })
  const app = await inD1({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card"),
      accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    ],
    goals,
    balanceChecks: ["Main bank", "Everyday card", "Savings"].map((name) =>
      checkRow(name, name === "Savings" ? 10_00_000_00 : 0, { date: "2026-11-25" }),
    ),
    categories: [...startCategories, lunch],
    items: repeating.map((name) => itemRow(name, { startsOn: "2016-12-05" })),
    settlements: repeating.flatMap((name) =>
      months.map((month) => {
        const date = addMonths("2016-12-05", month)
        const known = { result: "skipped", pastSettled: month < months.length - 1 } as const
        return settlementRow(name, date, known)
      }),
    ),
    cardStatements: months.map((month) => {
      const statementDate = addMonths("2016-12-20", month)
      const dueDate = addMonths("2017-01-08", month)
      return billRow("Everyday card", { statementDate, dueDate })
    }),
  })
  await env.DB.prepare(
    `WITH RECURSIVE days(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM days WHERE n < ?1 - 1)
     INSERT INTO transactions (
       id, version, kind, account_id, to_account_id, amount, date, entered_at, note, category_id,
       goal_id, assumed, before_check, to_before_check, next_bill
     )
     SELECT '00000000-0000-4000-8000-' || printf('%012d', n), 1,
       CASE n % 50 WHEN 0 THEN 'move' WHEN 25 THEN 'in' WHEN 30 THEN 'back' ELSE 'out' END,
       iif(n % 3 AND n % 50, ?2, ?3),
       iif(n % 50, NULL, iif(n % 100, ?7, ?2)), 100 + n, date('2026-12-25', '-' || (n / 10) || ' days'), n, 'Tea',
       CASE n % 50 WHEN 0 THEN NULL WHEN 25 THEN ?6 ELSE iif(n % 2, ?4, ?5) END,
       iif(n % 100 = 50, (SELECT id FROM goals WHERE position = n / 100 % 10), NULL), 0, 0, 0, 0
     FROM days`,
  )
    .bind(
      ...[tenYears, idOf("Everyday card"), idOf("Main bank")],
      ...[lunch.id, categoryOf("Travel").id, categoryOf("Salary").id],
      idOf("Savings"),
    )
    .run()
  return app
}
