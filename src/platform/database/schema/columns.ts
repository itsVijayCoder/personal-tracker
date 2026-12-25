import { integer, text } from "drizzle-orm/sqlite-core"

/** What every row has that `commit` can change. The database's side of `Stored`. */
export const storedColumns = {
  id: text().primaryKey(),
  version: integer().notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(0),
}
