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
} from "../../src/shared/commit"
import { newId } from "../../src/shared/id"
import { invariant } from "../../src/shared/invariant"

type Table = Map<string, Stored>

function apply(table: Table, change: Change<AnyRows>): void {
  if (change.op === "delete") {
    table.delete(change.before.id)
    return
  }
  const row = change.op === "insert" ? change.row : change.after
  if (change.op === "insert" && table.has(row.id)) throw new BrokenConstraint("The id is taken")
  table.set(row.id, structuredClone(row))
}

/** Tables as plain objects, with the same `commit` as the database. Both pass the same tests. */
export function memoryStore<R>(start: { [T in keyof R & string]: readonly (R[T] & Stored)[] }) {
  const first = Object.entries<readonly Stored[]>(start)
  let tables = new Map<string, Table>(
    first.map(([name, rows]) => [name, new Map(rows.map((row) => [row.id, row]))]),
  )
  tables.set("changes", new Map())
  let revision = 0
  let used = new Set<string>()

  const commitNow = (...[given, about, context]: Parameters<Committer<AnyRows>["commit"]>) => {
    const { label, undo, once = [] } = about
    if (given.length === 0 && once.length === 0) return { changeId: null }
    const list = stampAll(given, context)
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
      if (change.op === "insert") continue
      const { id, version } = change.before
      if (tableOf(change.table).get(id)?.version !== version) throw movedVersion()
    }
    for (const change of list) apply(tableOf(change.table), change)

    const changeId = undo && list.length > 0 ? newId() : null
    if (changeId !== null) {
      const record = { id: changeId, version: 0, updatedAt: 0, label, list, undone: false }
      apply(tableOf("changes"), { op: "insert", table: "changes", row: stamp(record, context) })
    }
    tables = next
    used = nextUsed
    revision += 1
    return { changeId }
  }

  const updateNow = (name: string, id: string, change: (row: Stored) => Stored | null): boolean => {
    const row = tables.get(name)?.get(id)
    const after = row === undefined ? null : change(structuredClone(row))
    if (after === null) return false
    tables.get(name)?.set(id, after)
    return true
  }

  const rowsOf = (name: string) => structuredClone([...(tables.get(name)?.values() ?? [])])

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
