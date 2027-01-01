import { beforeEach, describe, expect, it } from "vitest"
import { makeUndoChange } from "../../src/modules/settings/application"
import type { AnyRows, Change } from "../../src/shared/commit"
import { contextOf } from "../helpers/context"
import { inD1, inMemory, type Note, note, type Store } from "./note-stores"

const a = note("a")
const b = note("b")
/** Last changed at another time than the others. */
const later = note("l", { updatedAt: 5 })
const insert = (row: Note): Change<AnyRows> => ({ op: "insert", table: "notes", row })
const remove = (before: Note): Change<AnyRows> => ({ op: "delete", table: "notes", before })
const rename = (before: Note, title: string): Change<AnyRows> => {
  const after = { ...before, title }
  return { op: "update", table: "notes", before, after }
}

/** A row without what tells how often it was changed. */
const content = ({ id, title, done, updatedAt }: Note) => ({ id, title, done, updatedAt })

describe.each([
  ["D1", inD1],
  ["memory", inMemory],
])("undo in %s", (_, open) => {
  let store: Store
  let changeId: string

  const save = async (changes: Change<AnyRows>[], { undo = true }: { undo?: boolean } = {}) => {
    const context = contextOf({ revision: await store.revision() })
    const about = { label: "Notes", undo }
    const saved = await store.commit.commit(changes, about, context)
    changeId = saved.changeId ?? changeId
  }
  const undo = async (later = 0, revision?: number) => {
    const context = contextOf({ revision: revision ?? (await store.revision()) })
    return makeUndoChange(store)({ changeId }, { ...context, now: context.now + later })
  }
  /** Everything there is, to see that a refusal touches nothing. */
  const everything = async () => [
    await store.notes(),
    await store.records(),
    await store.revision(),
  ]

  beforeEach(async () => {
    store = await open([a, b, later])
  })

  it.each([
    ["an insert", [insert(note("c", { version: 0 }))]],
    ["an update", [rename(a, "Other")]],
    ["several, each with its own time", [rename(a, "Other"), rename(later, "Another")]],
    ["a delete", [remove(a)]],
    [
      "a group of changes",
      [remove(b), rename(a, "Other"), insert(note("c", { version: 0, title: "Note b" }))],
    ],
  ])("brings back what was there before %s, in one commit", async (_change, changes) => {
    await save(changes)
    const revision = await store.revision()
    await undo()
    expect((await store.notes()).map(content)).toEqual([a, b, later].map(content))
    expect(await store.revision()).toBe(revision + 1)
  })

  it("never uses a version again, so an old screen cannot match", async () => {
    await save([rename(a, "Other"), remove(b)])
    await undo()
    expect((await store.notes()).map(({ version }) => version)).toEqual([3, 2, 1])
  })

  it("does nothing the second time, and says so", async () => {
    await save([rename(a, "Other")])
    await undo()
    const before = await everything()
    await expect(undo()).rejects.toMatchObject({
      code: "rule",
      message: "This was already undone.",
    })
    expect(await everything()).toEqual(before)
  })

  it("works once when it is asked for twice at the same moment", async () => {
    await save([rename(a, "Other")])
    const revision = await store.revision()
    const both = await Promise.allSettled([undo(0, revision), undo(0, revision)])
    expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"])
    await expect(undo()).rejects.toMatchObject({ code: "rule" })
  })

  it("is busy when something is stored after it was let in, and then asked again", async () => {
    await save([rename(a, "Other")])
    const letIn = await store.revision()
    const [, second = b] = await store.notes()
    await save([rename(second, "Third")], { undo: false })
    const before = await everything()
    await expect(undo(0, letIn)).rejects.toMatchObject({ code: "busy" })
    expect(await everything()).toEqual(before)
  })

  it.each([
    ["the same row", [a]],
    ["another row", [b]],
  ])("touches nothing once %s was changed since", async (_since, [other = a]) => {
    await save([rename(a, "Other")])
    const now = (await store.notes()).find(({ id }) => id === other.id) ?? other
    await save([rename(now, "Third")], { undo: false })
    const before = await everything()
    await expect(undo()).rejects.toMatchObject({
      code: "conflict",
      message: "Something else was changed since, so this cannot be undone.",
    })
    expect(await everything()).toEqual(before)
  })

  it("is too late for a record that does not say what came after it", async () => {
    await save([rename(a, "Other")])
    const changes = {
      find: async (id: string) => {
        const record = await store.changes.find(id)
        return record && { ...record, revision: null }
      },
    }
    const context = contextOf({ revision: await store.revision() })
    await expect(
      makeUndoChange({ ...store, changes })({ changeId }, context),
    ).rejects.toMatchObject({ code: "not_found" })
  })

  it("is too late after a day", async () => {
    await save([rename(a, "Other")])
    const before = await everything()
    await expect(undo(86_400_000)).rejects.toMatchObject({
      code: "not_found",
      message: "Too late to undo.",
    })
    expect(await everything()).toEqual(before)
    await undo(86_399_999)
  })

  it("is too late once the record was removed", async () => {
    changeId = crypto.randomUUID()
    await expect(undo()).rejects.toMatchObject({ code: "not_found" })
  })
})
