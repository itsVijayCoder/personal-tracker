import { getTableColumns, inArray, type SQL, sql } from "drizzle-orm"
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

type Repoint = Extract<Change<AnyRows>, { op: "repoint" }>

interface Run {
  op: Exclude<Change<AnyRows>["op"], "repoint">
  table: string
  rows: Stored[]
  /** The columns in which any of the rows of an update is not as it was. */
  changed: Set<string>
}

const changedIn = (before: object, after: object): string[] => {
  const old = new Map<string, unknown>(Object.entries(before))
  return Object.entries(after).flatMap(([name, value]) => (old.get(name) === value ? [] : [name]))
}

/** Neighbours with the same operation and table become one. The order of the list stays. */
function runsOf(list: readonly Change<AnyRows>[]): (Run | Repoint)[] {
  const runs: (Run | Repoint)[] = []
  for (const change of list) {
    if (change.op === "repoint") {
      runs.push(change)
      continue
    }
    const { op, table } = change
    const row = op === "insert" ? change.row : op === "update" ? change.after : change.before
    const last = runs.at(-1)
    const run =
      last !== undefined && last.op === op && last.table === table
        ? last
        : { op, table, rows: [], changed: new Set<string>() }
    if (run !== last) runs.push(run)
    run.rows.push(row)
    if (op === "update") {
      for (const name of changedIn(change.before, change.after)) run.changed.add(name)
    }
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
  const guardVersions = (name: string, rows: readonly Stored[]): Statement => {
    const table = tableOf(name)
    const seen = JSON.stringify(rows.map(({ id, version }) => [id, version]))
    return database.insert(commitGuard).select(sql`
      SELECT NULL, 0 FROM json_each(${seen}) AS seen WHERE NOT EXISTS (
        SELECT 1 FROM ${table}
        WHERE ${table.id} = json_extract(seen.value, '$[0]')
          AND ${table.version} = json_extract(seen.value, '$[1]')
      )`)
  }

  /** Many rows in one statement, with only the columns that changed: a new order is one number each. */
  const updateAll = (table: StoredTable, { rows, changed }: Run): Statement[] => {
    // The guard has made sure of the version, and all rows of one commit have the same time.
    const same = { version: sql`${table.version} + 1`, updatedAt: rows[0]?.updatedAt }
    const columns = Object.entries(getTableColumns(table)).filter(
      ([name]) => changed.has(name) && !(name in same),
    )
    const sets = columns.map(([name], index): [string, SQL] => [
      name,
      sql`seen.${sql.identifier(`column${String(index + 2)}`)}`,
    ])
    return chunks(rows, columns.length + 1).map((part) => {
      const values = part.map((row) => {
        const fields = new Map<string, unknown>(Object.entries(row))
        const changedValues = columns.map(([name, column]) => sql.param(fields.get(name), column))
        return sql`(${sql.join([sql.param(row.id), ...changedValues], sql`, `)})`
      })
      return database
        .update(table)
        .set({ ...same, ...Object.fromEntries(sets) })
        .from(sql`(VALUES ${sql.join(values, sql`, `)}) AS seen`)
        .where(sql`${table.id} = seen.column1`)
    })
  }

  /** One statement, however many rows there are. The ids are a single bound value. */
  const repoint = ({ table: name, column, ids, from, to }: Repoint, now: number): Statement => {
    const table = tableOf(name)
    const pointer = getTableColumns(table)[column]
    invariant(pointer !== undefined, `no column ${column} in ${name}`)
    return database
      .update(table)
      .set({ [column]: to, version: sql`${table.version} + 1`, updatedAt: now })
      .where(
        sql`${pointer} = ${from} AND ${table.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
      )
  }

  const store = (run: Run | Repoint, now: number): Statement[] => {
    if (run.op === "repoint") return [repoint(run, now)]
    const { op, rows } = run
    const table = tableOf(run.table)
    switch (op) {
      case "insert":
        return insertAll(table, rows)
      case "update":
        return updateAll(table, run)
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
    async commit(given, { label, undo, once = [], following = [] }, context) {
      if (given.length + once.length + following.length === 0) return { changeId: null }

      const list = stampAll([...given, ...following], context)
      const own = list.slice(0, given.length)
      const read = Object.groupBy(
        list.filter((change) => change.op === "update" || change.op === "delete"),
        ({ table }) => table,
      )
      const record: ChangeRecord | null =
        undo && own.length > 0
          ? stamp(
              { id: newId(), version: 0, updatedAt: 0, label, list: own, undone: false },
              context,
            )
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
          ...Object.entries(read).map(([name, rows = []]) =>
            guardVersions(
              name,
              rows.map(({ before }) => before),
            ),
          ),
          ...runsOf(list).flatMap((run) => store(run, context.now)),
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
