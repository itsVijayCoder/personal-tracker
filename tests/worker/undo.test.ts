import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { makeUndoChange } from "../../src/modules/settings/application"
import type { AnyRows, Change } from "../../src/shared/commit"
import { contextOf } from "../helpers/context"
import { inD1, inMemory, type Note, note, type Store } from "./note-stores"

const a = note("a")
const b = note("b")
const insert = (row: Note): Change<AnyRows> => ({ op: "insert", table: "notes", row })
const remove = (before: Note): Change<AnyRows> => ({ op: "delete", table: "notes", before })
const rename = (before: Note, title: string): Change<AnyRows> => {
  const after = { ...before, title }
  return { op: "update", table: "notes", before, after }
}

/** A row without what tells how often and when it was changed. */
const content = ({ id, title, done }: Note) => ({ id, title, done })

describe.each([
  ["D1", inD1],
  ["memory", inMemory],
])("undo in %s", (_, open) => {
  let store: Store
  let changeId: string

  const save = async (
    changes: Change<AnyRows>[],
    { undo = true, following = [] }: { undo?: boolean; following?: Change<AnyRows>[] } = {},
  ) => {
    const context = contextOf({ revision: await store.revision() })
    const about = { label: "Notes", undo, following }
    const saved = await store.commit.commit(changes, about, context)
    changeId = saved.changeId ?? changeId
  }
  const undo = async (later = 0, revision?: number) => {
    const context = contextOf({ revision: revision ?? (await store.revision()) })
    const undoChange = makeUndoChange({
      ...store,
      follow: (list) => Promise.resolve({ changes: list, emptied: [] }),
    })
    return undoChange({ changeId }, { ...context, now: context.now + later })
  }
  /** Everything there is, to see that a refusal touches nothing. */
  const everything = async () => [
    await store.notes(),
    await store.records(),
    await store.revision(),
  ]

  beforeEach(async () => {
    store = await open([a, b])
  })

  it.each([
    ["an insert", [insert(note("c", { version: 0 }))]],
    ["an update", [rename(a, "Other")]],
    ["a delete", [remove(a)]],
    [
      "a group of changes",
      [remove(b), rename(a, "Other"), insert(note("c", { version: 0, title: "Note b" }))],
    ],
  ])("brings back what was there before %s, in one commit", async (_change, changes) => {
    await save(changes)
    const revision = await store.revision()
    await undo()
    expect((await store.notes()).map(content)).toEqual([a, b].map(content))
    expect(await store.revision()).toBe(revision + 1)
  })

  it("never uses a version again, so an old screen cannot match", async () => {
    await save([rename(a, "Other"), remove(b)])
    await undo()
    expect((await store.notes()).map(({ version }) => version)).toEqual([3, 2])
  })

  it("leaves what only followed from it, also when that was changed since", async () => {
    await save([rename(a, "Other")], { following: [rename(b, "Followed")] })
    expect((await store.notes()).map(({ title }) => title)).toEqual(["Other", "Followed"])
    expect((await store.records()).map(({ list }) => list.length)).toEqual([1])
    const first = changeId
    const [, followed = b] = await store.notes()
    await save([rename(followed, "Followed again")])
    changeId = first
    await undo()
    expect((await store.notes()).map(({ title }) => title)).toEqual([a.title, "Followed again"])
  })

  it("has nothing to take back when all of it only followed", async () => {
    changeId = "none"
    await save([], { following: [rename(b, "Followed")] })
    expect(changeId).toBe("none")
    expect((await store.notes()).map(({ title }) => title)).toEqual([a.title, "Followed"])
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

  it.each([
    ["changed", (now: Note) => rename(now, "Third")],
    ["deleted", (now: Note) => remove(now)],
  ])("touches nothing when one of the rows was %s since", async (_since, change) => {
    await save([rename(a, "Other"), rename(b, "Another")])
    const [, second] = await store.notes()
    if (second === undefined) throw new Error("the second note is gone")
    await save([change(second)], { undo: false })
    const before = await everything()
    await expect(undo()).rejects.toMatchObject({
      code: "conflict",
      message: "This was changed again since, so it cannot be undone.",
    })
    expect(await everything()).toEqual(before)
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

  it("says so when something else was saved in between, so that it is asked for again", async () => {
    await save([rename(a, "Other")])
    await expect(undo(0, 0)).rejects.toMatchObject({ code: "busy" })
    await undo()
  })
})

it("says why when the database refuses, such as a title that is in use again", async () => {
  const store = await inD1([a])
  const context = contextOf()
  const about = { label: "Deleted", undo: true }
  const { changeId } = await store.commit.commit([remove(a)], about, context)
  const taken = insert(note("c", { title: a.title }))
  await store.commit.commit([taken], { label: "", undo: false }, contextOf({ revision: 1 }))
  const undoChange = makeUndoChange({
    ...store,
    follow: (list) => Promise.resolve({ changes: list, emptied: [] }),
  })
  await expect(
    undoChange({ changeId: changeId ?? "" }, contextOf({ revision: 2 })),
  ).rejects.toMatchObject({
    code: "conflict",
    message: "Something that was saved since depends on this, so it cannot be undone.",
  })
  const left = await env.DB.prepare("SELECT id FROM notes").all()
  expect(left.results).toEqual([{ id: "c" }])
})
