import { drizzle } from "drizzle-orm/d1"

/**
 * Asks for the binding only when a statement gets its values. So statements can be written when the
 * Worker starts: Cloudflare checks a new version without any bindings, and refuses one that needs
 * them there.
 */
export function openDatabase(env: Pick<Env, "DB">) {
  // All that Drizzle calls. It gives every statement its values, also when there are none.
  const later = {
    prepare: (sql: string) => ({
      bind: (...values: unknown[]) => env.DB.prepare(sql).bind(...values),
    }),
    batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- see above
  return drizzle(later as D1Database)
}

export type Database = ReturnType<typeof openDatabase>
