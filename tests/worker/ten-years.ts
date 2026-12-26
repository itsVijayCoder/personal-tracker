import { env } from "cloudflare:workers"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import { inD1 } from "./money-worlds"

/* A database as it is after ten years of ten entries a day, with the last check a month ago. */

export const tenYears = 36_500

export async function openTenYears(): Promise<MoneyApp> {
  const lunch = categoryRow("Lunch", { parentId: categoryOf("Food").id })
  const app = await inD1({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank"), cardRow("Everyday card")],
    balanceChecks: ["Main bank", "Everyday card"].map((name) =>
      checkRow(name, 0, { date: "2026-11-25" }),
    ),
    categories: [...startCategories, lunch],
  })
  await env.DB.prepare(
    `WITH RECURSIVE days(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM days WHERE n < ?1 - 1)
     INSERT INTO transactions (
       id, version, kind, account_id, to_account_id, amount, date, entered_at, note, category_id,
       assumed, before_check, to_before_check, next_bill
     )
     SELECT 'entry ' || n, 1, iif(n % 50, 'out', 'move'), iif(n % 3 AND n % 50, ?2, ?3),
       iif(n % 50, NULL, ?2), 100 + n, date('2026-12-25', '-' || (n / 10) || ' days'), n, 'Tea',
       iif(n % 50, iif(n % 2, ?4, ?5), NULL), 0, 0, 0, 0
     FROM days`,
  )
    .bind(tenYears, idOf("Everyday card"), idOf("Main bank"), lunch.id, categoryOf("Travel").id)
    .run()
  return app
}
