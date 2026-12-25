import * as z from "zod"
import { type Change, type Committer, stamp, type Stored } from "../../src/shared/commit"
import { contract } from "../../src/shared/contract"
import { AppError } from "../../src/shared/errors"
import { id } from "../../src/shared/id"
import type { UseCase } from "../../src/shared/use-case"

/*
 * A made-up feature, written as a milestone writes a real one: contracts and use cases. Its table is
 * in notes-table.ts. It shows that a new feature needs no change in the parts that all of them share.
 */

export interface Note extends Stored {
  title: string
  done: boolean
}

const input = z.object({
  id,
  version: z.int(),
  title: z.string().min(1).max(100),
  done: z.boolean(),
})
export type SaveNote = z.infer<typeof input>

export const noteContracts = {
  list: contract<Note[]>()({
    method: "GET",
    path: "/api/notes/list",
    access: "unlocked",
    input: z.object({}),
  }),
  save: contract<{ note: Note; changeId: string | null }>()({
    method: "POST",
    path: "/api/notes/save",
    access: "unlocked",
    input,
  }),
  remove: contract<{ changeId: string | null }>()({
    method: "POST",
    path: "/api/notes/remove",
    access: "unlocked",
    input: z.object({ id, version: z.int() }),
  }),
}

export interface NoteReader {
  all: () => Promise<Note[]>
  find: (id: string) => Promise<Note | null>
}
interface Ports {
  notes: NoteReader
  commit: Committer<{ notes: Note }>
}

export const makeListNotes =
  ({ notes }: Pick<Ports, "notes">): UseCase<unknown, Note[]> =>
  () =>
    notes.all()

/** Version 0 is a new note. One that is there already arrived before, and only its answer was lost. */
export const makeSaveNote =
  ({ notes, commit }: Ports): UseCase<SaveNote, { note: Note; changeId: string | null }> =>
  async (given, context) => {
    const before = await notes.find(given.id)
    if (given.version === 0 && before !== null) return { note: before, changeId: null }
    if (given.version !== (before?.version ?? 0)) {
      throw new AppError("conflict", "This note was changed somewhere else.")
    }
    const after = { ...given, updatedAt: 0 }
    const change: Change<{ notes: Note }> =
      before === null
        ? { op: "insert", table: "notes", row: after }
        : { op: "update", table: "notes", before, after }
    const { changeId } = await commit.commit([change], { label: given.title, undo: true }, context)
    return { note: stamp(after, context), changeId }
  }

/** With the rule that at least one note must remain. */
export const makeRemoveNote =
  ({
    notes,
    commit,
  }: Ports): UseCase<{ id: string; version: number }, { changeId: string | null }> =>
  async (given, context) => {
    const all = await notes.all()
    const before = all.find((note) => note.id === given.id)
    if (before === undefined) throw new AppError("not_found", "This note is gone.")
    if (all.length === 1) throw new AppError("rule", "At least one note must remain.")
    return commit.commit(
      [{ op: "delete", table: "notes", before: { ...before, version: given.version } }],
      { label: before.title, undo: true },
      context,
    )
  }
