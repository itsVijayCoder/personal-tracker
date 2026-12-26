import * as z from "zod"
import { id } from "@/shared/id"

/** The lists that have an order. Expense and income categories are two of them. */
export const reorderInput = z.strictObject({
  list: z.enum(["accounts", "types", "out", "in"]),
  /** The new order. What it leaves out keeps its place behind the others. */
  ids: z.array(id).min(1).max(500),
})
export type ReorderInput = z.infer<typeof reorderInput>

/** All rows in the order that was asked for. None is lost, none comes twice. */
export function inOrder<Row extends { id: string }>(
  rows: readonly Row[],
  ids: readonly string[],
): readonly Row[] {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const named = [...new Set(ids)].flatMap((one) => byId.get(one) ?? [])
  const isNamed = new Set(named)
  return [...named, ...rows.filter((row) => !isNamed.has(row))]
}
