import { globSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const ours = `
  SELECT name FROM sqlite_schema
  WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != 'd1_migrations'
`

/** Tables of one row that is always there. The row has the name of its table as its id. */
const neverEmpty = ["settings", "data_state"]

/** Empties the local D1 database that `wrangler dev --persist-to <state>` uses, while it runs, and starts it again. */
export function emptyDatabase(state: string): void {
  // metadata.sqlite in the same folder belongs to the local runtime.
  const files = globSync("v3/d1/*/*.sqlite", { cwd: state, exclude: ["**/metadata.sqlite"] })
  for (const file of files) {
    const database = new DatabaseSync(join(state, file), { enableForeignKeyConstraints: false })
    const tables = database
      .prepare(ours)
      .all()
      .map(({ name }) => String(name))
    database.exec(tables.map((name) => `DELETE FROM "${name}";`).join("\n"))
    for (const name of tables.filter((name) => neverEmpty.includes(name))) {
      database.prepare(`INSERT INTO "${name}" (id) VALUES (?)`).run(name)
    }
    database.close()
  }
}
