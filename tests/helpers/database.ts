import { globSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const ours = `
  SELECT name FROM sqlite_schema
  WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != 'd1_migrations'
`

/** Empties the local D1 database that `wrangler dev --persist-to <state>` uses, while it runs. */
export function emptyDatabase(state: string): void {
  // metadata.sqlite in the same folder belongs to the local runtime.
  const files = globSync("v3/d1/*/*.sqlite", { cwd: state, exclude: ["**/metadata.sqlite"] })
  for (const file of files) {
    const database = new DatabaseSync(join(state, file), { enableForeignKeyConstraints: false })
    const tables = database.prepare(ours).all()
    database.exec(tables.map(({ name }) => `DELETE FROM "${String(name)}";`).join("\n"))
    database.close()
  }
}
