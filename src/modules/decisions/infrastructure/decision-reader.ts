import { inArray, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { decisions } from "@/platform/database/schema/decisions"
import type { DecisionReader } from "../application"

export function makeDecisionReader(database: Database): DecisionReader {
  const byKeys = database
    .select()
    .from(decisions)
    .where(inArray(decisions.id, sql`(select value from json_each(${sql.placeholder("keys")}))`))
    .prepare()
  return { find: (keys) => byKeys.all({ keys: JSON.stringify(keys) }) }
}
