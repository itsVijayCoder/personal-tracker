import { env } from "cloudflare:workers"
import { openDatabase } from "../../src/platform/database/open"

/** The database, with a record of every statement that goes to it. */
export function watchD1() {
  const sent: { sql: string; values: unknown[] }[] = []
  const watched = openDatabase({
    DB: new Proxy(env.DB, {
      get: (target, name) => {
        if (name !== "prepare") return (Reflect.get(target, name) as () => unknown).bind(target)
        return (sql: string) => {
          const statement = target.prepare(sql)
          const bind = statement.bind.bind(statement)
          statement.bind = (...values) => {
            sent.push({ sql, values })
            return bind(...values)
          }
          return statement
        }
      },
    }),
  })
  /** How many rows they read, as D1 itself counts them. */
  const rowsRead = async () => {
    const answers = await env.DB.batch(
      sent.map(({ sql, values }) => env.DB.prepare(sql).bind(...values)),
    )
    return answers.reduce((sum, { meta }) => sum + meta.rows_read, 0)
  }
  return { watched, sent, rowsRead }
}
