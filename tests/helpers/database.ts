import { globSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { whileQuiet } from "./front"

const ours = `
  SELECT name FROM sqlite_schema
  WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != 'd1_migrations'
`

/** Tables of one row that is always there. The row has the name of its table as its id. */
const neverEmpty = ["settings", "data_state"]

/**
 * Opens the local D1 database that `wrangler dev --persist-to <state>` uses, while it runs. SQLite
 * refuses a second writer at once, so this is the only way in, and it waits until the app is quiet.
 */
async function change(state: string, run: (database: DatabaseSync) => void): Promise<void> {
  const front = process.env.E2E_FRONT
  if (front === undefined) changeNow(state, run)
  else
    await whileQuiet(front, () => {
      changeNow(state, run)
    })
}

function changeNow(state: string, run: (database: DatabaseSync) => void): void {
  // metadata.sqlite in the same folder belongs to the local runtime.
  const files = globSync("v3/d1/*/*.sqlite", { cwd: state, exclude: ["**/metadata.sqlite"] })
  for (const file of files) {
    const database = new DatabaseSync(join(state, file), { enableForeignKeyConstraints: false })
    run(database)
    database.close()
  }
}

type Row = Record<string, string | number | null>

/** Adds rows to each table that is named. One row can stand for a list of one. */
export async function insertRows(
  state: string,
  rows: Record<string, Row | readonly Row[]>,
): Promise<void> {
  await change(state, (database) => {
    const all = Object.entries(rows).flatMap(([table, given]) =>
      (Array.isArray(given) ? (given as readonly Row[]) : [given as Row]).map(
        (row) => [table, row] as const,
      ),
    )
    // Together, as thousands of rows would each wait for the disk.
    database.exec("BEGIN")
    for (const [table, row] of all) {
      const [names, values] = [Object.keys(row), Object.values(row)]
      const places = values.map(() => "?").join(", ")
      database
        .prepare(`INSERT INTO "${table}" (${names.join(", ")}) VALUES (${places})`)
        .run(...values)
    }
    database.exec("COMMIT")
  })
}

/** Writes into the one row of settings. */
export async function changeSettings(state: string, values: Row): Promise<void> {
  await change(state, (database) => {
    const names = Object.keys(values).map((name) => `${name} = ?`)
    database.prepare(`UPDATE settings SET ${names.join(", ")}`).run(...Object.values(values))
  })
}

/** Empties the database, and starts it again. */
export async function emptyDatabase(state: string): Promise<void> {
  await change(state, (database) => {
    const tables = database
      .prepare(ours)
      .all()
      .map(({ name }) => String(name))
    database.exec(tables.map((name) => `DELETE FROM "${name}";`).join("\n"))
    for (const name of tables.filter((name) => neverEmpty.includes(name))) {
      database.prepare(`INSERT INTO "${name}" (id) VALUES (?)`).run(name)
    }
  })
}

const ages = { hour: "-0 days", day: "-1 day", months: "-2 months" } as const

/**
 * Makes every balance older. The clock of these tests stands still, and an entry only counts when it
 * was entered after its account was checked. On the day of the check the app also asks about that.
 */
export async function ageChecks(state: string, by: keyof typeof ages = "day"): Promise<void> {
  await change(state, (database) => {
    database.exec("UPDATE balance_checks SET checked_at = checked_at - 3600000")
    database.exec(`UPDATE balance_checks SET date = date(date, '${ages[by]}')`)
  })
}

/**
 * Makes everything that was set up a week older, as the clock of these tests stands still: what was
 * due on the 31st was due on the 24th. The days of cards and items have to be after the 7th.
 */
export async function letAWeekPass(state: string): Promise<void> {
  const before = (column: string) => `${column} = date(${column}, '-7 days')`
  await change(state, (database) => {
    database.exec(`
      UPDATE items SET ${before("starts_on")},
        rule = json_set(rule, '$.day', CAST(strftime('%d', starts_on, '-7 days') AS INTEGER));
      UPDATE accounts SET statement_day = statement_day - 7, due_day = due_day - 7;
      UPDATE card_statements SET ${before("statement_date")}, ${before("due_date")};
      UPDATE balance_checks SET ${before("date")}, checked_at = checked_at - 7 * 86400000;
      UPDATE settings SET ${before("tracking_since")};
    `)
  })
}
