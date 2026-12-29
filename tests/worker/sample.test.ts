import { env } from "cloudflare:workers"
import { eq } from "drizzle-orm"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { makeUndoChange } from "../../src/modules/settings/application"
import { settingsContracts } from "../../src/modules/settings/domain"
import { makeChangeReader } from "../../src/modules/settings/infrastructure"
import { committerFor } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { changes } from "../../src/platform/database/schema/commit"
import { defineRoute } from "../../src/server/define-route"
import { newId } from "../../src/shared/id"
import {
  makeListNotes,
  makeRemoveNote,
  makeSaveNote,
  type Note,
  type NoteReader,
  noteContracts,
} from "../sample/notes"
import { createNotes, notes } from "../sample/notes-table"
import { requestFor, signedIn } from "./requests"

/* The sample feature from the request to the database and back, as every real one will run. */

const database = openDatabase(env)

// What a real feature writes in its infrastructure, the table map and the container.
const reader: NoteReader = {
  all: () => database.select().from(notes).orderBy(notes.title),
  find: async (id) => (await database.select().from(notes).where(eq(notes.id, id)).get()) ?? null,
}
const commit = committerFor(database, { notes, changes })
const routesWith = (ports: { notes: NoteReader }) => ({
  list: defineRoute(noteContracts.list, () => makeListNotes(ports)),
  save: defineRoute(noteContracts.save, () => makeSaveNote({ ...ports, commit })),
  remove: defineRoute(noteContracts.remove, () => makeRemoveNote({ ...ports, commit })),
  undo: defineRoute(settingsContracts.undo, () =>
    makeUndoChange({
      ...{ changes: makeChangeReader(database), commit },
      follow: (list) => Promise.resolve({ changes: list, emptied: [] }),
    }),
  ),
})
const routes = routesWith({ notes: reader })

const send = async (route: (typeof routes)[keyof typeof routes], input: unknown) => {
  const response = await route.handle(requestFor(route, input), signedIn())
  return { status: response.status, body: await response.json<Record<string, unknown>>() }
}
const titles = async () => (await reader.all()).map(({ title }) => title)
const note = (title: string) => ({ id: newId(), version: 0, title, done: false })

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await env.DB.batch(["DROP TABLE IF EXISTS notes", createNotes].map((sql) => env.DB.prepare(sql)))
})

describe("a new feature", () => {
  it("saves, lists and undoes with its own files only", async () => {
    const tea = note("Tea")
    const saved = await send(routes.save, tea)
    expect(saved).toMatchObject({ status: 200, body: { note: { ...tea, version: 1 } } })

    const changed = await send(routes.save, { ...tea, version: 1, title: "Coffee" })
    expect(await titles()).toEqual(["Coffee"])
    expect(await send(routes.undo, { changeId: changed.body.changeId })).toEqual({
      status: 200,
      body: { changeId: null, emptied: [] },
    })
    expect((await send(routes.list, {})).body).toMatchObject([{ title: "Tea", version: 3 }])
  })

  it("stores a new row once when the answer got lost and the request comes again", async () => {
    const tea = note("Tea")
    const first = await send(routes.save, tea)
    const again = await send(routes.save, tea)
    expect(again).toEqual({ status: 200, body: { note: first.body.note, changeId: null } })
    expect(await titles()).toEqual(["Tea"])
  })

  it("tells the second of two devices that save the same row", async () => {
    const tea = note("Tea")
    await send(routes.save, tea)
    const both = ["Phone", "Laptop"].map((title) => ({ ...tea, version: 1, title }))
    const answers = await Promise.all(both.map((input) => send(routes.save, input)))
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    // `call` sends a busy one again. Then it hears what really happened.
    const late = both[answers.findIndex(({ status }) => status === 409)]
    expect(await send(routes.save, late)).toMatchObject({ status: 409, body: { code: "conflict" } })
    expect(await titles()).not.toContain(late?.title)
  })
})

/** Reads as usual, but gives the answer only when as many as expected have read. */
function readTogether(expected: number): NoteReader {
  const { promise: allHaveRead, resolve } = Promise.withResolvers<undefined>()
  let reading = 0
  return {
    ...reader,
    all: async () => {
      const seen = await reader.all()
      reading += 1
      if (reading === expected) resolve(undefined)
      await allHaveRead
      return seen
    },
  }
}

describe("a rule about several rows, here that at least one must remain", () => {
  let stored: Note[]

  beforeEach(async () => {
    for (const title of ["Ravi", "Meena"]) await send(routes.save, note(title))
    stored = await reader.all()
  })

  it("holds when both are removed at the same moment, each seeing the other", async () => {
    const together = routesWith({ notes: readTogether(2) })
    const answers = await Promise.all(stored.map((one) => send(together.remove, one)))
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    const second = answers.findIndex(({ status }) => status === 409)
    expect(answers[second]?.body).toMatchObject({ code: "busy" })
    expect(await titles()).toHaveLength(1)

    // Sent again, the rule itself refuses.
    expect(await send(routes.remove, stored[second])).toMatchObject({
      status: 422,
      body: { code: "rule", message: "At least one note must remain." },
    })
    expect(await titles()).toHaveLength(1)
  })

  it("is decided on a permission that still holds: what is stored in between makes it busy", async () => {
    const [meena, ravi] = stored
    const interrupted = defineRoute(noteContracts.save, () => async (input, context) => {
      // Another device is quicker, after this request was let in and before it reads anything.
      await send(routes.save, { ...meena, title: "Meena, changed" })
      return makeSaveNote({ notes: reader, commit })(input, context)
    })
    expect(await send(interrupted, { ...ravi, title: "Ravi, changed" })).toMatchObject({
      status: 409,
      body: { code: "busy" },
    })
    expect(await titles()).toEqual(["Meena, changed", "Ravi"])
  })
})
