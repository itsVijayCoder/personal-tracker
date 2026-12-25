/** What every row has that can be changed. `commit` alone counts `version` and sets `updatedAt`. */
interface Stored {
  id: string
  version: number
  updatedAt: number
}

/** Rows of any table, for code that works on changes without knowing what they are about. */
export type AnyRows = Record<string, Stored>

export type Change<R> = {
  [T in keyof R & string]:
    | { op: "insert"; table: T; row: R[T] }
    | { op: "update"; table: T; before: R[T]; after: R[T] }
    | { op: "delete"; table: T; before: R[T] }
}[keyof R & string]

/** Something that works a single time. `key` is a hash or an id, never a secret itself. */
export interface Once {
  kind: "grant" | "challenge" | "recovery" | "owner"
  key: string
}
