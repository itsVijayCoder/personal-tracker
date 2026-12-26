import type { Change } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import { inOrder, type ReorderInput } from "../domain"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"

/** The rows that have the order of a list. A smaller category is ordered with its main one. */
function rowsOf(stored: StoredLists, list: ReorderInput["list"]) {
  switch (list) {
    case "accounts":
      return { table: "accounts", rows: stored.accounts.filter(({ typeId }) => typeId !== null) }
    case "types":
      return { table: "accountTypes", rows: stored.types }
    case "out":
    case "in":
      return {
        table: "categories",
        rows: stored.categories.filter(({ kind, parentId }) => kind === list && parentId === null),
      }
  }
}

/**
 * Stores the order of a list in one commit. It has no version to send: of two devices, the one that
 * ordered last wins, and what the other one added or took away in between stays as it is.
 */
export const makeReorder =
  ({ money, commit }: MoneyPorts): UseCase<ReorderInput, { changeId: string | null }> =>
  async ({ list, ids }, context) => {
    const { table, rows } = rowsOf(await money.lists(), list)
    const changes = inOrder<(typeof rows)[number]>(rows, ids).flatMap((before, position) =>
      before.position === position
        ? []
        : [{ op: "update", table, before, after: { ...before, position } } as Change<MoneyRows>],
    )
    return commit.commit(changes, { label: "Order", undo: true }, context)
  }
