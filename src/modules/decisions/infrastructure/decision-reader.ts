import { eq, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { decisions } from "@/platform/database/schema/decisions"
import type { DecisionReader } from "../application"

export function makeDecisionReader(database: Database): DecisionReader {
  const byKey = database
    .select()
    .from(decisions)
    .where(eq(decisions.id, sql.placeholder("key")))
    .prepare()
  return { find: async (key) => (await byKey.get({ key })) ?? null }
}
