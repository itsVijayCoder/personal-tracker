import { AppError } from "./errors"
import { newId } from "./id"
import { invariant } from "./invariant"
import type { Context } from "./use-case"

/** What every row has that can be changed. A new one starts with version 0, `commit` does the rest. */
export interface Stored {
  id: string
  version: number
  updatedAt: number
}

/** Rows of any table, for code that works on changes without knowing what they are about. */
export type AnyRows = Record<string, Stored>

/**
 * Rows that point to one row and are to point to another, by one of their columns. There can be
 * thousands, so they are named by id only.
 */
interface Repoint<Table extends string, Column extends string> {
  op: "repoint"
  table: Table
  column: Column
  ids: readonly string[]
  from: string
  to: string
}

export type Change<R> = {
  [T in keyof R & string]:
    | { op: "insert"; table: T; row: R[T] }
    | { op: "update"; table: T; before: R[T]; after: R[T] }
    | { op: "delete"; table: T; before: R[T] }
    // Any column, where the tables are not known.
    | Repoint<T, string extends keyof R ? string : keyof R[T] & string>
}[keyof R & string]

/** Something that works a single time. `key` is a hash or an id, never a secret itself. */
export interface Once {
  kind: "grant" | "challenge" | "recovery" | "owner"
  key: string
}

interface About {
  /** Says in words what changed. */
  label: string
  undo: boolean
  once?: readonly Once[]
  /** The rows are as they were before, so they keep the time that they have. */
  isUndo?: boolean
}

interface CommitterOf<OneChange> {
  commit: (
    changes: readonly OneChange[],
    about: About,
    context: Context,
  ) => Promise<{ changeId: string | null }>
}

/**
 * The one way to change data. Stores the whole list or nothing, and refuses with `busy` when
 * anything was stored since the request was let in, or `conflict` when a row is not as it was read.
 *
 * Written by way of the changes, so that TypeScript lets a use case that knows three tables take
 * the committer that knows them all.
 */
export type Committer<R> = CommitterOf<Change<R>>

/** What is kept to undo a commit. */
export interface ChangeRecord extends Stored {
  label: string
  /** All of it, as it was stored. */
  list: readonly Change<AnyRows>[]
  undone: boolean
  /** What the commit left. Null in a record that is older than this. */
  revision: number | null
}

/** A record of a commit that is let in with this context, as far as it is always the same. */
export const newRecord = ({ revision }: Pick<Context, "revision">) => ({
  ...{ id: newId(), version: 0, updatedAt: 0, undone: false },
  revision: revision + 1,
})

/**
 * The database refuses a row, such as a second one with the same id. A use case checks before it
 * commits, so this is a bug.
 */
export class BrokenConstraint extends Error {
  override readonly name = "BrokenConstraint"
}

/** A row as `commit` stores it. Versions only go up, so an old one can never fit again. */
export const stamp = <Row extends Stored>(row: Row, { now }: Pick<Context, "now">): Row => ({
  ...row,
  version: row.version + 1,
  updatedAt: now,
})

/** The list as it is stored, the same for every version of `commit`. */
export function stampAll(
  changes: readonly Change<AnyRows>[],
  { now }: Pick<Context, "now">,
  { isUndo = false }: Pick<About, "isUndo"> = {},
): Change<AnyRows>[] {
  // The time of the settings is the clock of the lock, so it is always the true one (migration 0002).
  const stamped = (table: string, row: Stored) =>
    stamp(row, { now: isUndo && table !== "settings" ? row.updatedAt : now })
  const rows = changes.flatMap((change) => {
    const { table } = change
    if (change.op === "repoint") return change.ids.map((id) => `${table} ${id}`)
    const { id } = change.op === "insert" ? change.row : change.before
    return [`${table} ${id}`]
  })
  invariant(new Set(rows).size === rows.length, "one commit that changes a row twice")

  return changes.map((change) => {
    if (change.op === "delete" || change.op === "repoint") return change
    if (change.op === "insert") return { ...change, row: stamped(change.table, change.row) }
    const { before, after } = change
    invariant(before.id === after.id, "a change of the id of a row")
    return { ...change, after: stamped(change.table, { ...after, version: before.version }) }
  })
}

export const busy = () => new AppError("busy", "Could not save just now.")
export const movedVersion = () =>
  new AppError("conflict", "This was changed somewhere else in the meantime.")
export const usedBefore = () => new AppError("conflict", "This works once, and it was used before.")
