import { eq, getTableColumns, inArray, sql } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
import type { SQLiteTable } from "drizzle-orm/sqlite-core"
import {
  type AnyRows,
  BrokenConstraint,
  type Change,
  type ChangeRecord,
  type Committer,
  type Stored,
  busy,
  movedVersion,
  stamp,
  stampAll,
  usedBefore,
} from "@/shared/commit"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import { findInFailure } from "./failure"
import type { Database } from "./open"
import { changes, commitGuard, dataState, usedOnce } from "./schema/commit"
import { type Rows, type StoredTable, tables } from "./tables"

type Statement = BatchItem<"sqlite">

/** D1 takes 100 bound values in one statement. */
const boundValues = 90

function chunks<Item>(items: readonly Item[], valuesOfEach: number): Item[][] {
  const size = Math.floor(boundValues / valuesOfEach)
  return Array.from({ length: Math.ceil(items.length / size) }, (_chunk, index) =>
    items.slice(index * size, (index + 1) * size),
  )
}

interface Run {
  op: Change<AnyRows>["op"]
  table: string
  rows: Stored[]
}

/** Neighbours with the same operation and table become one. The order of the list stays. */
function runsOf(list: readonly Change<AnyRows>[]): Run[] {
  const runs: Run[] = []
  for (const change of list) {
    const { op, table } = change
    const row = op === "insert" ? change.row : op === "update" ? change.after : change.before
    const last = runs.at(-1)
    if (last?.op === op && last.table === table) last.rows.push(row)
    else runs.push({ op, table, rows: [row] })
  }
  return runs
}

/** The names of our constraints, as SQLite puts them into its message, and what they mean. */
const refusals = [
  [/CHECK constraint failed: revision_moved/, busy],
  [/CHECK constraint failed: version_moved/, movedVersion],
  [/UNIQUE constraint failed: used_once\./, usedBefore],
] as const

function explain(error: unknown): unknown {
  const refusal = refusals.find(([pattern]) => findInFailure(error, pattern))
  if (refusal) return refusal[1]()
  return findInFailure(error, /SQLITE_CONSTRAINT/)
    ? new BrokenConstraint("The database refused a row", { cause: error })
    : error
}

/** Commits changes of the given tables. The app uses `makeCommitter`, tests bring their own table. */
export function committerFor(
  database: Database,
  known: Readonly<Record<string, StoredTable>>,
): Committer<AnyRows> {
  const tableOf = (name: string): StoredTable => {
    const table = known[name]
    invariant(table !== undefined, `no table ${name} in the table map`)
    return table
  }

  const insertAll = (table: SQLiteTable, rows: readonly object[]): Statement[] =>
    chunks(rows, Object.keys(getTableColumns(table)).length).map((part) =>
      database.insert(table).values(part),
    )

  /** Breaks a constraint, and the batch with it, unless the revision is the one that was read. */
  const guardRevision = (revision: number): Statement =>
    database.insert(commitGuard).select(sql`
      SELECT 0, NULL WHERE NOT EXISTS (
        SELECT 1 FROM ${dataState} WHERE ${dataState.revision} = ${revision}
      )`)

  /** Breaks a constraint, and the batch with it, unless each row is there as it was read. */
  const guardVersions = (name: string, rows: readonly Stored[]): Statement[] => {
    const table = tableOf(name)
    return chunks(rows, 2).map((part) => {
      const pairs = part.map(({ id, version }) => sql`(${id}, ${version})`)
      return database.insert(commitGuard).select(sql`
        SELECT NULL, 0 FROM (VALUES ${sql.join(pairs, sql`, `)}) AS seen WHERE NOT EXISTS (
          SELECT 1 FROM ${table}
          WHERE ${table.id} = seen.column1 AND ${table.version} = seen.column2
        )`)
    })
  }

  /** An update takes a statement for each row. The rows of the others share one. */
  const store = ({ op, table: name, rows }: Run): Statement[] => {
    const table = tableOf(name)
    switch (op) {
      case "insert":
        return insertAll(table, rows)
      case "update":
        return rows.map((row) => database.update(table).set(row).where(eq(table.id, row.id)))
      case "delete":
        return chunks(rows, 1).map((part) =>
          database.delete(table).where(
            inArray(
              table.id,
              part.map(({ id }) => id),
            ),
          ),
        )
    }
  }

  return {
    async commit(given, { label, undo, once = [] }, context) {
      if (given.length === 0 && once.length === 0) return { changeId: null }

      const list = stampAll(given, context)
      const read = Object.groupBy(
        list.flatMap((change) => (change.op === "insert" ? [] : [change])),
        ({ table }) => table,
      )
      const record: ChangeRecord | null =
        undo && list.length > 0
          ? stamp({ id: newId(), version: 0, updatedAt: 0, label, list, undone: false }, context)
          : null

      try {
        // The revision comes first: once it has moved, no other refusal can be trusted.
        await database.batch([
          guardRevision(context.revision),
          database.update(dataState).set({ revision: sql`${dataState.revision} + 1` }),
          ...insertAll(
            usedOnce,
            once.map((used) => ({ ...used, usedAt: context.now })),
          ),
          ...Object.entries(read).flatMap(([name, rows = []]) =>
            guardVersions(
              name,
              rows.map(({ before }) => before),
            ),
          ),
          ...runsOf(list).flatMap(store),
          ...insertAll(changes, record === null ? [] : [record]),
        ])
      } catch (error) {
        throw explain(error)
      }
      return { changeId: record?.id ?? null }
    },
  }
}

export const makeCommitter = (database: Database): Committer<Rows> => committerFor(database, tables)

/** For undo, which also marks its own record. It takes any row, as its lists come from a commit. */
export const makeUndoCommitter = (database: Database): Committer<AnyRows> =>
  committerFor(database, { ...tables, changes })
