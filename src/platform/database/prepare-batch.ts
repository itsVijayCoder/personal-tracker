import { fillPlaceholders } from "drizzle-orm"
import type { BatchItem, BatchResponse } from "drizzle-orm/batch"
import type { PreparedQuery } from "drizzle-orm/session"
import type { Database } from "./open"

type Read = BatchItem<"sqlite"> & { prepare: () => PreparedQuery }

/**
 * Statements that are written once and then sent together, each time with other values for their
 * placeholders. Drizzle can do either, and not both: its `batch` leaves placeholders empty.
 */
export function prepareBatch<const Reads extends readonly Read[]>(
  { $client }: Database,
  reads: Reads,
): (values: Record<string, unknown>) => Promise<BatchResponse<Reads>> {
  const prepared = reads.map((read) => read.prepare())
  return async (values) => {
    const answers = await $client.batch(
      prepared.map((read) => {
        const { sql, params } = read.getQuery()
        return $client.prepare(sql).bind(...fillPlaceholders(params, values))
      }),
    )
    return prepared.map((read, index) =>
      read.mapResult(answers[index], true),
    ) as BatchResponse<Reads>
  }
}
