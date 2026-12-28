import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { settingsContracts } from "@/modules/settings/domain"
import { fakeServer, refuse } from "../../tests/helpers/fake-server"
import { show } from "../../tests/helpers/show"
import { type Note, noteContracts } from "../../tests/sample/notes"
import { make } from "./changes"
import { makeQueryClient } from "./query-client"
import { useLock } from "./stores/lock"
import { useNotice } from "./stores/notice"
import { useAnswer } from "./use-answer"
import { useChange } from "./use-change"

/* The browser's side of the sample feature: its own hook, and nothing changed in client. */

const tea: Note = { id: crypto.randomUUID(), version: 1, updatedAt: 1, title: "Tea", done: false }

function useSaveNote() {
  return useChange(noteContracts.save, {
    update: (cached, given) => {
      cached.update(noteContracts.list, {}, (notes) =>
        notes.map((note) =>
          note.id === given.id ? { ...note, ...given, version: note.version + 1 } : note,
        ),
      )
    },
    message: ({ note }) => `Saved ${note.title}`,
  })
}

function Notes() {
  const notes = useAnswer(noteContracts.list, {})
  const { mutate } = useSaveNote()
  if (notes.is === "failed") return <p>It failed</p>
  const [note] = notes.is === "there" ? notes.data : []
  if (note === undefined) return <p>Nothing here</p>
  const { id, version, title, done } = note
  return (
    <>
      <h1>{title}</h1>
      <button
        onClick={() => {
          mutate({ id, version, done, title: `${title}!` })
        }}
      >
        Louder
      </button>
      <button
        onClick={() => {
          mutate(
            { id, version, done, title: `${title}?` },
            {
              stored: ({ message }) => heard.push(message),
              refused: (why) => heard.push(why),
            },
          )
        }}
      >
        Ask
      </button>
      <input
        type="checkbox"
        aria-label="Done"
        checked={done}
        onChange={() => {
          mutate({ id, version, title, done: !done })
        }}
      />
    </>
  )
}

/** Another part of the page that reads the same. */
function Count() {
  const notes = useAnswer(noteContracts.list, {})
  return <p>{notes.is === "there" ? notes.data.length : ""}</p>
}

let client: ReturnType<typeof makeQueryClient>
let server: ReturnType<typeof fakeServer>
/** What a form was told that waits for the answer. */
let heard: string[]
/** What the server holds. */
let stored: Note

const comeBack = () => document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
const title = page.getByRole("heading")
const titleIs = (text: string) => expect.poll(() => title.query()?.textContent).toBe(text)
const louder = page.getByRole("button", { name: "Louder" })
const notice = () => useNotice.getState().notice
const saves = () => server.asked(noteContracts.save) as Note[]

/** A real server in small: it keeps the row and refuses an old version. */
const save = (given: { id: string; version: number; title: string; done: boolean }) => {
  if (given.version !== stored.version) return refuse("conflict", "Changed somewhere else.")
  stored = { ...given, version: stored.version + 1, updatedAt: 2 }
  return { note: stored, changeId: crypto.randomUUID() }
}

/** Something that ends when the test says so. */
const hold = <T,>(answer: () => T) => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  return {
    release: () => {
      resolve(undefined)
    },
    answer: () => promise.then(answer),
  }
}

/** For what must not happen, as there is nothing to wait for. */
const aMoment = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(async () => {
  stored = tea
  heard = []
  server = fakeServer()
  server.on(noteContracts.list, () => [stored])
  server.on(noteContracts.save, save)
  useNotice.setState({ notice: null })
  useLock.setState({ state: "open" })
  client = makeQueryClient()
  show(
    <QueryClientProvider client={client}>
      <Notes />
    </QueryClientProvider>,
  )
  await titleIs("Tea")
})
afterEach(() => vi.unstubAllGlobals())

describe("a change", () => {
  it("shows before the answer, then says what was saved", async () => {
    const { release, answer } = hold(() => save({ ...tea, title: "Tea!" }))
    server.on(noteContracts.save, answer)
    await userEvent.click(louder)
    await titleIs("Tea!")
    expect(notice()).toBeNull()
    expect(stored).toBe(tea)

    release()
    await expect.poll(notice).toMatchObject({ kind: "stored", message: "Saved Tea!" })
    await titleIs("Tea!")
  })

  it("takes the old value back when it is refused, with the reason", async () => {
    const { release, answer } = hold(() => refuse("rule", "Tea is never loud."))
    server.on(noteContracts.save, answer)
    await userEvent.click(louder)
    await titleIs("Tea!")
    release()
    await titleIs("Tea")
    expect(notice()).toMatchObject({
      kind: "refused",
      message: "Tea is never loud.",
      onRetry: null,
    })
  })

  it("reads again afterwards, so that everything on screen is what is stored", async () => {
    server.on(noteContracts.save, () => {
      stored = { ...tea, title: "What the server made of it", version: 2 }
      return { note: stored, changeId: null }
    })
    await userEvent.click(louder)
    await titleIs("What the server made of it")
    expect(notice()).toMatchObject({ onUndo: null })
  })

  it("is not lost to a read that was under way", async () => {
    const { release, answer } = hold(() => [tea])
    server.on(noteContracts.list, answer)
    comeBack()
    await expect.poll(() => server.asked(noteContracts.list)).toHaveLength(2)

    const saving = hold(() => save({ ...tea, title: "Tea!" }))
    server.on(noteContracts.save, saving.answer)
    await userEvent.click(louder)
    release()
    await expect.poll(() => client.isFetching()).toBe(0)
    await titleIs("Tea!")

    server.on(noteContracts.list, () => [stored])
    saving.release()
    await expect.poll(notice).toMatchObject({ kind: "stored" })
  })
})

it("is not lost to another part of the page that opens meanwhile and reads the same", async () => {
  const { release, answer } = hold(() => save({ ...tea, title: "Tea!" }))
  server.on(noteContracts.save, answer)
  await userEvent.click(louder)
  await titleIs("Tea!")
  show(
    <QueryClientProvider client={client}>
      <Notes />
      <Count />
    </QueryClientProvider>,
  )
  await aMoment()
  expect(title.element().textContent).toBe("Tea!")
  expect(server.asked(noteContracts.list)).toHaveLength(1)
  // Afterwards everything is read again.
  release()
  await expect.poll(() => server.asked(noteContracts.list)).toHaveLength(2)
  await titleIs("Tea!")
})

describe("a form that waits for the answer", () => {
  const ask = page.getByRole("button", { name: "Ask" })

  it("hears what was stored, and says it itself", async () => {
    await userEvent.click(ask)
    await expect.poll(() => heard).toEqual(["Saved Tea?"])
    expect(notice()).toBeNull()
  })

  it("hears why it was refused, with nothing said beside it", async () => {
    server.on(noteContracts.save, () => refuse("rule", "Tea is never asked."))
    await userEvent.click(ask)
    await expect.poll(() => heard).toEqual(["Tea is never asked."])
    await titleIs("Tea")
    expect(notice()).toBeNull()
  })

  it("hears that what waited behind another change is not saved either", async () => {
    const first = hold(() => refuse("conflict", "Changed somewhere else."))
    server.on(noteContracts.save, first.answer)
    await userEvent.click(louder)
    await userEvent.click(ask)
    first.release()
    await expect
      .poll(() => heard)
      .toEqual(["Changed somewhere else. What you changed after it was not saved either."])
    expect(saves()).toHaveLength(1)
  })
})

describe("coming back to the app", () => {
  it("reads again", async () => {
    stored = { ...tea, title: "Changed on another device" }
    comeBack()
    await titleIs("Changed on another device")
  })

  it("does not ask again for what the server has refused", async () => {
    server.on(noteContracts.list, () => refuse("rule", "Not today."))
    comeBack()
    await expect.poll(() => client.getQueryCache().getAll()[0]?.state.status).toBe("error")
    expect(server.asked(noteContracts.list)).toHaveLength(2)
  })

  it("asks three times in all when the server is busy", async () => {
    server.on(noteContracts.list, () => refuse("busy", "Could not read just now."))
    comeBack()
    await expect.poll(() => client.getQueryCache().getAll()[0]?.state.status).toBe("error")
    expect(server.asked(noteContracts.list)).toHaveLength(4)
  })

  it("does not ask again when something before the server refuses", async () => {
    server.on(noteContracts.list, () => new Response("<h1>1027</h1>", { status: 429 }))
    comeBack()
    await expect.poll(() => client.getQueryCache().getAll()[0]?.state.status).toBe("error")
    expect(server.asked(noteContracts.list)).toHaveLength(2)
  })

  it("shows no old answer when it could not read again, whatever is changed elsewhere", async () => {
    server.on(noteContracts.list, () => refuse("rule", "Not today."))
    comeBack()
    const failed = page.getByText("It failed")
    await expect.element(failed).toBeVisible()
    make(client, {
      preview: (cached) => {
        cached.update(noteContracts.list, {}, (notes) => [...notes])
      },
      send: () => new Promise(() => undefined),
    })
    await aMoment()
    await expect.element(failed).toBeVisible()
  })

  it("waits with that while a change is on its way, and does it afterwards", async () => {
    const { release, answer } = hold(() => save({ ...tea, title: "Tea!" }))
    server.on(noteContracts.save, answer)
    await userEvent.click(louder)
    comeBack()
    await aMoment()
    expect(server.asked(noteContracts.list)).toHaveLength(1)
    release()
    await expect.poll(() => server.asked(noteContracts.list)).toHaveLength(2)
    await titleIs("Tea!")
  })
})

describe("two quick changes to the same row", () => {
  it("are sent one after the other, the second on top of the first", async () => {
    const first = hold(() => save({ ...tea, title: "Tea!" }))
    server.on(noteContracts.save, first.answer)
    await userEvent.click(louder)
    await userEvent.click(louder)
    await titleIs("Tea!!")
    expect(saves()).toHaveLength(1)

    server.on(noteContracts.save, save)
    first.release()
    await expect.poll(() => stored.title).toBe("Tea!!")
    expect(saves()).toMatchObject([
      { version: 1, title: "Tea!" },
      { version: 2, title: "Tea!!" },
    ])
    await expect.poll(notice).toMatchObject({ kind: "stored", message: "Saved Tea!!" })
  })

  it("never write over what another device has saved", async () => {
    const elsewhere = { ...tea, version: 2, title: "Saved on the laptop" }
    stored = elsewhere
    const first = hold(() => refuse("conflict", "Changed somewhere else."))
    server.on(noteContracts.save, first.answer)
    await userEvent.click(louder)
    const done = page.getByRole("checkbox", { name: "Done" })
    await userEvent.click(done)
    await expect.element(done).toBeChecked()

    // The second was made on top of the first, and guessed the version that the laptop has made.
    server.on(noteContracts.save, save)
    first.release()
    await titleIs("Saved on the laptop")
    await expect.element(done).not.toBeChecked()
    await aMoment()
    expect(saves()).toHaveLength(1)
    expect(stored).toBe(elsewhere)
    expect(notice()).toMatchObject({
      kind: "refused",
      message: "Changed somewhere else. What you changed after it was not saved either.",
      onRetry: null,
    })
  })

  it("are both sent again, in order, when trying again can help", async () => {
    const first = hold(() => new Response("<h1>Hotel</h1>"))
    server.on(noteContracts.save, first.answer)
    await userEvent.click(louder)
    await userEvent.click(louder)
    first.release()
    await expect.poll(notice).toMatchObject({ kind: "refused" })
    await titleIs("Tea")
    expect(saves()).toHaveLength(1)

    server.on(noteContracts.save, save)
    const refused = notice()
    if (refused?.kind === "refused") refused.onRetry?.()
    await titleIs("Tea!!")
    await expect.poll(() => stored).toMatchObject({ title: "Tea!!", version: 3 })
  })
})

it("keeps the first of two changes when only the second is refused", async () => {
  const first = hold(() => save({ ...tea, title: "Tea!" }))
  server.on(noteContracts.save, first.answer)
  await userEvent.click(louder)
  await userEvent.click(louder)
  server.on(noteContracts.save, () => refuse("rule", "Not that loud."))
  // Nothing is read again in this test, so what is on screen is what the browser made of it.
  server.on(noteContracts.list, () => new Promise(() => undefined))
  first.release()
  await expect.poll(notice).toMatchObject({ kind: "refused" })
  await titleIs("Tea!")
})

describe("busy", () => {
  const busy = () => refuse("busy", "Could not save just now.")

  it("twice and then stored shows no message about it", async () => {
    const seen: unknown[] = []
    const stop = useNotice.subscribe((state) => seen.push(state.notice))
    let times = 0
    server.on(noteContracts.save, (given) => (++times < 3 ? busy() : save(given)))
    await userEvent.click(louder)
    await expect.poll(() => seen).toMatchObject([{ kind: "stored", message: "Saved Tea!" }])
    expect(saves()).toHaveLength(3)
    stop()
  })

  it("three times brings the old value back and offers to try again", async () => {
    server.on(noteContracts.save, busy)
    await userEvent.click(louder)
    await expect.poll(notice).toMatchObject({
      kind: "refused",
      message: "Could not save just now.",
    })
    await titleIs("Tea")
    expect(saves()).toHaveLength(3)

    server.on(noteContracts.save, save)
    const refused = notice()
    if (refused?.kind === "refused") refused.onRetry?.()
    await expect.poll(notice).toMatchObject({ kind: "stored", message: "Saved Tea!" })
    // The very same request, so a new row could not be stored twice.
    expect(new Set(saves().map((input) => JSON.stringify(input))).size).toBe(1)
  })
})

describe("a lost connection", () => {
  it("brings the old value back and offers to try again", async () => {
    server.on(noteContracts.save, () => new Response("<h1>Hotel</h1>"))
    await userEvent.click(louder)
    await expect.poll(notice).toMatchObject({
      kind: "refused",
      message: expect.stringContaining("cannot be reached") as unknown,
      onRetry: expect.any(Function) as unknown,
    })
    await titleIs("Tea")
  })

  it("after the server had saved shows what is stored", async () => {
    server.on(noteContracts.save, (given) => {
      save(given)
      return new Response("<h1>Hotel</h1>")
    })
    await userEvent.click(louder)
    await expect.poll(notice).toMatchObject({ kind: "refused" })
    await titleIs("Tea!")
  })
})

describe("Undo", () => {
  const undoLast = async () => {
    await expect.poll(notice).toMatchObject({ kind: "stored" })
    const last = notice()
    useNotice.setState({ notice: null })
    if (last?.kind === "stored") last.onUndo?.()
  }

  it("asks the server with the change's id, and shows what is there then", async () => {
    server.on(settingsContracts.undo, () => {
      stored = { ...tea, version: 3 }
      return { changeId: null }
    })
    await userEvent.click(louder)
    await titleIs("Tea!")
    await undoLast()
    await titleIs("Tea")
    expect(server.asked(settingsContracts.undo)).toEqual([
      { changeId: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown },
    ])
    expect(notice()).toBeNull()
  })

  it("after a later change explains itself, and leaves the later one", async () => {
    const why = "This was changed again since, so it cannot be undone."
    server.on(settingsContracts.undo, () => refuse("conflict", why))
    await userEvent.click(louder)
    await undoLast()
    await expect.poll(notice).toMatchObject({ kind: "refused", message: why, onRetry: null })
    await titleIs("Tea!")
  })
})

describe.each(["locked", "signed_out"] as const)("when the server says %s", (code) => {
  const nothing = page.getByText("Nothing here")

  it("a change takes everything off the screen and tells the lock, without a message", async () => {
    server.on(noteContracts.save, () => refuse(code, "Unlock first."))
    server.on(noteContracts.list, () => refuse(code, "Unlock first."))
    await userEvent.click(louder)
    await expect.element(nothing).toBeVisible()
    expect(useLock.getState()).toEqual({ state: code })
    expect(notice()).toBeNull()
    expect(server.asked(noteContracts.list)).toHaveLength(1)
  })

  it("a read does so too, and an answer that comes later brings nothing back", async () => {
    const late = hold(() => save({ ...tea, title: "Tea!" }))
    server.on(noteContracts.save, late.answer)
    await userEvent.click(louder)
    await userEvent.click(louder)
    await titleIs("Tea!!")

    server.on(noteContracts.list, () => refuse(code, "Unlock first."))
    await client.refetchQueries()
    await expect.element(nothing).toBeVisible()
    late.release()
    await expect.poll(() => stored.title).toBe("Tea!")
    await aMoment()
    await expect.element(nothing).toBeVisible()
    expect(notice()).toBeNull()
    expect(saves()).toHaveLength(1)
  })

  it("a change that waits is not sent any more, nor a busy one again", async () => {
    const first = hold(() => refuse("busy", "Could not save just now."))
    server.on(noteContracts.save, first.answer)
    await userEvent.click(louder)
    await userEvent.click(louder)
    server.on(noteContracts.list, () => refuse(code, "Unlock first."))
    await client.refetchQueries()
    await expect.element(nothing).toBeVisible()

    first.release()
    await aMoment(400)
    expect(saves()).toHaveLength(1)
  })

  it("nothing that was sent stays in memory", async () => {
    server.on(noteContracts.save, () => refuse("rule", "Tea is never loud."))
    await userEvent.click(louder)
    await expect.poll(notice).toMatchObject({ kind: "refused" })
    server.on(noteContracts.list, () => refuse(code, "Unlock first."))
    await client.refetchQueries()
    await expect.element(nothing).toBeVisible()
    const kept = [...client.getMutationCache().getAll(), ...client.getQueryCache().getAll()].map(
      ({ state }) => JSON.stringify(state),
    )
    expect(kept.join()).not.toContain("Tea")
  })
})
