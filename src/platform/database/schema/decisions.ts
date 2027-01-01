import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { DateKey } from "@/shared/date"
import { storedColumns } from "./columns"

/** The cards that somebody put off. The id of a row is the key of its card. */
export const decisions = sqliteTable(
  "decisions",
  {
    ...storedColumns,
    quietUntil: text("quiet_until").$type<DateKey>().notNull(),
    /** What was missing when somebody said "Got it". Once that has grown, the card asks again. */
    amount: integer(),
  },
  // Of all that were ever put off, Home needs the few that are quiet still.
  (table) => [index("decisions_quiet").on(table.quietUntil)],
)
