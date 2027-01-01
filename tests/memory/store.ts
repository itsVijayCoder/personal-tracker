import {
  type AnyRows,
  BrokenConstraint,
  type Change,
  type ChangeRecord,
  type Committer,
  type Stored,
  busy,
  movedVersion,
  newRecord,
  stamp,
  stampAll,
  usedBefore,
} from "../../src/shared/commit"
import { invariant } from "../../src/shared/invariant"

type Table = Map<string, Stored>

/** A row that nobody can change, so that it can be handed out as often as it is read. */
function frozen<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value
  Object.values(value).forEach(frozen)
  return Object.freeze(value)
}

function apply(table: Table, change: Change<AnyRows>, now: number): void {
  if (change.op === "repoint") {
    const { column, ids, from, to } = change
    for (const id of ids) {
      const row = table.get(id)
      if (row === undefined || new Map(Object.entries(row)).get(column) !== from) continue
      table.set(id, frozen({ ...stamp(row, { now }), [column]: to }))
    }
    return
  }
  if (change.op === "delete") {
    table.delete(change.before.id)
    return
  }
  const row = change.op === "insert" ? change.row : change.after
  if (change.op === "insert" && table.has(row.id)) throw new BrokenConstraint("The id is taken")
  table.set(row.id, frozen(structuredClone(row)))
}

/** What no two rows of a table may share, as in the database. Null is never the same as null. */
type Unique<R> = { [T in keyof R & string]?: readonly (readonly (keyof R[T] & string)[])[] }

function refuseTwins(rows: readonly Stored[], keys: readonly (readonly string[])[]): void {
  for (const columns of keys) {
    const seen = new Set<string>()
    for (const row of rows) {
      const cells = new Map<string, unknown>(Object.entries(row))
      const values = columns.map((column) => cells.get(column) ?? null)
      if (values.includes(null)) continue
      const key = JSON.stringify(values)
      if (seen.has(key)) throw new BrokenConstraint(`Two rows with the same ${columns.join(", ")}`)
      seen.add(key)
    }
  }
}

/** The columns that point to a row of another table, which has to be there as in the database. */
type Points<R> = {
  [T in keyof R & string]?: Partial<Record<keyof R[T] & string, keyof R & string>>
}

const nextUndone = (list: readonly Change<AnyRows>[]) =>
  list.flatMap((one) => (one.op === "update" && one.table === "changes" ? [one.after.id] : []))[0]

/**
 * Undo puts back exactly what was there before: every row of every table, with its time. Only the
 * versions go on. Nobody keeps the time of rows by the thousand, and that of the settings is the
 * clock of the lock.
 */
function refuseOtherThanBefore(
  before: ReadonlyMap<string, Table>,
  after: ReadonlyMap<string, Table>,
  list: readonly Change<AnyRows>[],
): void {
  const many = new Set(list.flatMap((change) => (change.op === "repoint" ? change.ids : [])))
  for (const [name, rows] of after) {
    if (name === "changes") continue
    const said = (row: Stored | undefined) => {
      const isTimed = row !== undefined && name !== "settings" && !many.has(row.id)
      return row && JSON.stringify({ ...row, version: 0, ...(!isTimed && { updatedAt: 0 }) })
    }
    const old = before.get(name) ?? new Map<string, Stored>()
    for (const id of new Set([...old.keys(), ...rows.keys()])) {
      const [was, is] = [old.get(id), rows.get(id)]
      if (was !== is) invariant(said(was) === said(is), `Undo left another row of ${name}`)
    }
  }
}

/** Tables as plain objects, with the same `commit` as the database. Both pass the same tests. */
export function memoryStore<R>(
  start: { [T in keyof R & string]: readonly (R[T] & Stored)[] },
  unique: Unique<R> = {},
  points: Points<R> = {},
) {
  const pointers = Object.entries<Partial<Record<string, string>> | undefined>(points)
  const keysOf = new Map(Object.entries<readonly (readonly string[])[] | undefined>(unique))
  const first = Object.entries<readonly Stored[]>(start)
  let tables = new Map<string, Table>(
    first.map(([name, rows]) => [
      name,
      new Map(rows.map((row) => [row.id, frozen(structuredClone(row))])),
    ]),
  )
  tables.set("changes", new Map())
  /** What was there before the last commit that can be undone. */
  let last: { id: string; tables: ReadonlyMap<string, Table> } | null = null
  let revision = 0
  let used = new Set<string>()

  const commitNow = (...[given, about, context]: Parameters<Committer<AnyRows>["commit"]>) => {
    const { label, undo, once = [], isUndo = false } = about
    if (given.length + once.length === 0) return { changeId: null }
    const list = stampAll(given, context, { isUndo })
    if (context.revision !== revision) throw busy()

    // Everything happens to copies, which take the place of the tables at the very end.
    const next = new Map(Array.from(tables, ([name, rows]) => [name, new Map(rows)]))
    const nextUsed = new Set(used)
    const tableOf = (name: string): Table => {
      const table = next.get(name)
      invariant(table !== undefined, `no table ${name} in this store`)
      return table
    }

    for (const { kind, key } of once) {
      if (nextUsed.has(`${kind} ${key}`)) throw usedBefore()
      nextUsed.add(`${kind} ${key}`)
    }
    for (const change of list) {
      if (change.op === "insert" || change.op === "repoint") continue
      const { id, version } = change.before
      if (tableOf(change.table).get(id)?.version !== version) throw movedVersion()
    }
    for (const change of list) apply(tableOf(change.table), change, context.now)
    for (const name of new Set(list.map(({ table }) => table))) {
      refuseTwins([...tableOf(name).values()], keysOf.get(name) ?? [])
    }

    const gone = new Set(
      list.flatMap((one) => (one.op === "delete" ? [`${one.table} ${one.before.id}`] : [])),
    )
    for (const [name, columns = {}] of gone.size === 0 ? [] : pointers) {
      for (const [column, to = ""] of Object.entries(columns)) {
        const isLeft = [...tableOf(name).values()].some((row) =>
          gone.has(`${to} ${String(new Map<string, unknown>(Object.entries(row)).get(column))}`),
        )
        if (isLeft) throw new BrokenConstraint(`${name} points to a row of ${to} that is gone`)
      }
    }

    const record =
      undo && list.length > 0 ? stamp({ ...newRecord(context), label, list }, context) : null
    if (record !== null) {
      apply(tableOf("changes"), { op: "insert", table: "changes", row: record }, context.now)
    }
    if (isUndo) {
      invariant(last !== null && nextUndone(list) === last.id, "Undo of another commit")
      refuseOtherThanBefore(last.tables, next, list)
    }
    last = record && { id: record.id, tables }
    tables = next
    used = nextUsed
    revision += 1
    return { changeId: record?.id ?? null }
  }

  const updateNow = (name: string, id: string, change: (row: Stored) => Stored | null): boolean => {
    const row = tables.get(name)?.get(id)
    const after = row === undefined ? null : change(structuredClone(row))
    if (after === null) return false
    tables.get(name)?.set(id, frozen(structuredClone(after)))
    return true
  }

  const rowsOf = (name: string) => [...(tables.get(name)?.values() ?? [])]

  return {
    commit: (async (...given) =>
      Promise.resolve(commitNow(...given))) satisfies Committer<AnyRows>["commit"],
    /** One conditional update outside `commit`. Gives back nothing to change nothing. */
    updateAlone: async <T extends keyof R & string>(
      table: T,
      id: string,
      change: (row: R[T]) => R[T] | null,
    ) => Promise.resolve(updateNow(table, id, change as (row: Stored) => Stored | null)),
    // Only rows of these types were put in.
    rows: <T extends keyof R & string>(table: T) => rowsOf(table) as R[T][],
    records: () => rowsOf("changes") as ChangeRecord[],
    revision: () => revision,
  }
}

export type MemoryStore<R> = ReturnType<typeof memoryStore<R>>
