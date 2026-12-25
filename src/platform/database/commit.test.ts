import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { BrokenConstraint, type ChangeRecord, type Committer } from "@/shared/commit"
import { contextOf } from "../../../tests/helpers/context"
import { memoryStore } from "../../../tests/memory/store"
import { createNotes, notes } from "../../../tests/sample/notes-table"
import { committerFor, makeCommitter } from "./commit"
import { openDatabase } from "./open"
import { changes } from "./schema/commit"
import { settings } from "./schema/settings"
import { readState } from "./state"

type Note = typeof notes.$inferSelect
type Rows = { notes: Note }

interface Store {
  commit: Committer<Rows>["commit"]
  notes: () => Promise<Note[]>
  records: () => Promise<ChangeRecord[]>
  revision: () => Promise<number>
}

const database = openDatabase(env)

const inD1 = async (start: Note[]): Promise<Store> => {
  await env.DB.batch(
    [
      "DROP TABLE IF EXISTS notes",
      createNotes,
      "DELETE FROM changes",
      "DELETE FROM used_once",
      "UPDATE data_state SET revision = 0",
    ].map((sql) => env.DB.prepare(sql)),
  )
  for (const note of start) await database.insert(notes).values(note)
  return {
    commit: committerFor(database, { notes }).commit,
    notes: () => database.select().from(notes).orderBy(notes.id),
    records: () => database.select().from(changes),
    revision: async () => (await readState(database)).revision,
  }
}

const inMemory = (start: Note[]): Promise<Store> => {
  const store = memoryStore<Rows>({ notes: start })
  return Promise.resolve({
    commit: store.commit,
    notes: () => Promise.resolve(store.rows("notes").toSorted((a, b) => a.id.localeCompare(b.id))),
    records: () => Promise.resolve(store.records()),
    revision: () => Promise.resolve(store.revision()),
  })
}

const note = (id: string, different: Partial<Note> = {}): Note => ({
  id,
  version: 1,
  updatedAt: 1,
  title: `Note ${id}`,
  done: false,
  ...different,
})
const tick = (before: Note) =>
  ({ op: "update", table: "notes", before, after: { ...before, done: true } }) as const
const add = (row: Note) => ({ op: "insert", table: "notes", row }) as const
const remove = (before: Note) => ({ op: "delete", table: "notes", before }) as const

const quiet = { label: "", undo: false }
const context = contextOf()
const { now } = context

/** What each of several things that ran at the same moment came to. */
const outcomes = async (running: Promise<unknown>[]) =>
  (await Promise.allSettled(running))
    .map((one) => (one.status === "fulfilled" ? "stored" : (one.reason as { code: string }).code))
    .sort()

describe.each([
  ["D1", inD1],
  ["memory", inMemory],
])("commit in %s", (_, open) => {
  const a = note("a")
  const b = note("b")
  let store: Store

  beforeEach(async () => {
    store = await open([a, b])
  })

  const nothingStored = async () => {
    expect(await store.notes()).toEqual([a, b])
    expect(await store.records()).toEqual([])
    expect(await store.revision()).toBe(0)
  }

  it("stores inserts, updates and deletes, with the next version and the time", async () => {
    const fresh = note("c", { version: 0, updatedAt: 0 })
    await store.commit([add(fresh), tick(a), remove(b)], quiet, context)
    expect(await store.notes()).toEqual([
      { ...a, done: true, version: 2, updatedAt: now },
      { ...fresh, version: 1, updatedAt: now },
    ])
    expect(await store.revision()).toBe(1)
  })

  it("counts on from the version it read, whatever the new row says", async () => {
    const after = { ...a, title: "New", version: 40, updatedAt: 7 }
    await store.commit([{ op: "update", table: "notes", before: a, after }], quiet, context)
    expect((await store.notes())[0]).toMatchObject({ title: "New", version: 2, updatedAt: now })
  })

  it("stores nothing when the last of three changes breaks a constraint", async () => {
    const list = [remove(b), add(note("c")), add(note("a", { title: "The id is taken" }))]
    await expect(store.commit(list, quiet, context)).rejects.toThrow(BrokenConstraint)
    await nothingStored()
  })

  it.each([
    ["update", tick],
    ["delete", remove],
  ])("refuses to %s a row whose version has moved, and stores nothing", async (_op, change) => {
    const seenLongAgo = { ...b, version: 0 }
    await expect(
      store.commit([tick(a), change(seenLongAgo)], { ...quiet, undo: true }, context),
    ).rejects.toMatchObject({ code: "conflict" })
    await nothingStored()
  })

  it("refuses to change a row that is gone", async () => {
    await expect(store.commit([tick(note("z"))], quiet, context)).rejects.toMatchObject({
      code: "conflict",
    })
    await nothingStored()
  })

  it.each([1, -1])(
    "answers busy when the revision is off by %i, and stores nothing",
    async (by) => {
      const moved = contextOf({ revision: by })
      // Also when a version has moved as well: only a new try can tell what is true now.
      for (const change of [tick(a), tick({ ...a, version: 0 })]) {
        await expect(
          store.commit(
            [change],
            { ...quiet, undo: true, once: [{ kind: "grant", key: "g" }] },
            moved,
          ),
        ).rejects.toMatchObject({ code: "busy" })
      }
      await nothingStored()
      // The grant was not spent by the tries that failed.
      await store.commit([tick(a)], { ...quiet, once: [{ kind: "grant", key: "g" }] }, context)
    },
  )

  it("stores one of two commits that read the same revision, whichever rows they change", async () => {
    const both = [tick(a), tick(b)].map((change) => store.commit([change], quiet, context))
    expect(await outcomes(both)).toEqual(["busy", "stored"])
    expect((await store.notes()).filter(({ done }) => done)).toHaveLength(1)
    expect(await store.revision()).toBe(1)
  })

  describe("something that works once", () => {
    const once = [{ kind: "recovery", key: "code" }] as const

    it("works once at the same moment", async () => {
      const both = [tick(a), tick(b)].map((change) =>
        store.commit([change], { ...quiet, once }, context),
      )
      expect(await outcomes(both)).toEqual(["busy", "stored"])
    })

    it("does not work again later, and takes everything with it that depends on it", async () => {
      await store.commit([tick(a)], { ...quiet, once }, context)
      const later = store.commit([tick(b)], { ...quiet, once }, contextOf({ revision: 1 }))
      await expect(later).rejects.toMatchObject({ code: "conflict" })
      expect((await store.notes())[1]).toEqual(b)
      expect(await store.revision()).toBe(1)
    })

    it("is another thing under another kind, and needs no change beside it", async () => {
      await store.commit([], { ...quiet, once }, context)
      const other = [{ kind: "grant", key: "code" }] as const
      await store.commit([], { ...quiet, once: other }, contextOf({ revision: 1 }))
      await expect(
        store.commit([], { ...quiet, once }, contextOf({ revision: 2 })),
      ).rejects.toMatchObject({ code: "conflict" })
    })
  })

  it("keeps more rows together than one statement can hold", async () => {
    const many = Array.from({ length: 60 }, (_row, index) => note(`n${index + 10}`, { version: 0 }))
    await store.commit(many.map(add), { label: "Many", undo: true }, context)
    const stored = (await store.notes()).slice(2)
    expect(stored.map(({ id }) => id)).toEqual(many.map(({ id }) => id))

    // The last of them has moved, so none of the 60 may go.
    const list = stored.map((row) => remove(row))
    const spoiled = [...list.slice(0, -1), remove(note("n69", { version: 9 }))]
    await expect(store.commit(spoiled, quiet, contextOf({ revision: 1 }))).rejects.toMatchObject({
      code: "conflict",
    })
    expect(await store.notes()).toHaveLength(62)

    await store.commit(list, quiet, contextOf({ revision: 1 }))
    expect(await store.notes()).toEqual([a, b])
  })

  it("allows an empty list and stores nothing, also when the revision has moved", async () => {
    const about = { label: "Nothing", undo: true }
    expect(await store.commit([], about, contextOf({ revision: 9 }))).toEqual({ changeId: null })
    await nothingStored()
  })

  it("keeps what is needed to undo, exactly as it was stored", async () => {
    const { changeId } = await store.commit([tick(a)], { label: "Ticked", undo: true }, context)
    expect(await store.records()).toEqual([
      {
        id: changeId,
        version: 1,
        updatedAt: now,
        label: "Ticked",
        list: [
          {
            op: "update",
            table: "notes",
            before: a,
            after: { ...a, done: true, version: 2, updatedAt: now },
          },
        ],
        undone: false,
      },
    ])
  })

  it("keeps nothing when it cannot be undone", async () => {
    expect(await store.commit([tick(a)], quiet, context)).toEqual({ changeId: null })
    expect(await store.records()).toEqual([])
  })

  it("refuses a list that changes one row twice, which is a bug", async () => {
    await expect(store.commit([tick(a), remove(a)], quiet, context)).rejects.toThrow("Impossible")
    await nothingStored()
  })
})

describe("commit in D1 only", () => {
  it("sends one batch, however long the list is", async () => {
    const store = await inD1([])
    const batch = vi.spyOn(env.DB, "batch")
    const many = Array.from({ length: 60 }, (_row, index) => add(note(`n${index}`)))
    await store.commit(many, { label: "Many", undo: true }, context)
    expect(batch).toHaveBeenCalledOnce()
    batch.mockRestore()
  })

  it("stores nothing when the database itself refuses a value", async () => {
    const store = await inD1([note("a")])
    const list = [tick(note("a")), add(note("b", { title: "" }))]
    await expect(store.commit(list, quiet, context)).rejects.toThrow(BrokenConstraint)
    expect(await store.notes()).toEqual([note("a")])
    expect(await store.revision()).toBe(0)
  })

  it("changes the tables of the app, choices in JSON included", async () => {
    await inD1([])
    const read = () => database.select().from(settings).get()
    const before = await read()
    if (before === undefined) throw new Error("the migration wrote no settings")
    const after = { ...before, look: { sky: "sea" } }
    const change = { op: "update", table: "settings", before, after } as const
    await makeCommitter(database).commit([change], quiet, context)
    expect(await read()).toEqual({ ...after, version: 1, updatedAt: now })
  })

  it("does not guard with a state that is not there", async () => {
    const store = await inD1([note("a")])
    await env.DB.prepare("DELETE FROM data_state").run()
    await expect(store.commit([tick(note("a"))], quiet, context)).rejects.toMatchObject({
      code: "busy",
    })
    await env.DB.prepare("INSERT INTO data_state (id) VALUES ('data_state')").run()
  })
})
