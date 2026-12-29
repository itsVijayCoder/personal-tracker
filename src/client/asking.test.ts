import type { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { moneyContracts } from "@/modules/money/domain"
import { settingsContracts } from "@/modules/settings/domain"
import { newId } from "@/shared/id"
import { fakeServer, refuse } from "../../tests/helpers/fake-server"
import { closeApp, make } from "./changes"
import { makeQueryClient } from "./query-client"
import { useAskedGoals } from "./stores/asked-goals"
import { useNotice } from "./stores/notice"
import { changeOf, undoOf } from "./use-change"

/* What happens between "Which goal did it come from?" and what is stored. */

const bike = newId()
const question = (over = 2_000_00) => ({
  over,
  goals: [{ id: bike, name: "Bike", holds: 5_000_00 }],
})
const ask = (over?: number) => {
  const { over: much, goals } = question(over)
  return refuse("goals", "Say which.", { over: String(much), goals: JSON.stringify(goals) })
}
const { removeEntry } = moneyContracts
const input = { id: newId(), version: 1 }
const from = (amount: number) => [{ goalId: bike, amount }]

let client: QueryClient
let server: ReturnType<typeof fakeServer>
const asked = () => useAskedGoals.getState()
const notice = () => useNotice.getState().notice
const send = (asker = {}) => {
  make(
    client,
    changeOf(
      client,
      removeEntry,
      input,
      { update: () => undefined, message: () => "Deleted" },
      asker,
    ),
  )
}
const saved = (emptied: string[] = []) => ({
  changeId: newId(),
  balances: [],
  reopened: [],
  emptied,
})

beforeEach(() => {
  client = makeQueryClient()
  server = fakeServer()
  useNotice.setState({ notice: null })
  server.on(removeEntry, ({ fromGoals }) => (fromGoals === undefined ? ask() : saved()))
})
afterEach(() => {
  closeApp(client, "locked")
  vi.unstubAllGlobals()
})

describe("a change that takes away what goals hold", () => {
  it("asks, and is sent again with the answer", async () => {
    send()
    await expect.poll(() => asked().question).toEqual(question())
    expect(asked()).toMatchObject({ isOpen: true, isSent: false })
    expect(notice()).toBeNull()
    asked().answer(from(2_000_00))
    await expect.poll(notice).toMatchObject({ kind: "stored", message: "Deleted" })
    expect(asked()).toMatchObject({ isOpen: false })
    expect(server.asked(removeEntry)).toEqual([input, { ...input, fromGoals: from(2_000_00) }])
  })

  it("asks anew when the answer fits no more", async () => {
    server.on(removeEntry, ({ fromGoals }) =>
      fromGoals === undefined ? ask() : fromGoals[0]?.amount === 2_000_00 ? ask(3_000_00) : saved(),
    )
    send()
    await expect.poll(() => asked().isOpen).toBe(true)
    const { times } = asked()
    asked().answer(from(2_000_00))
    await expect.poll(() => asked().question?.over).toBe(3_000_00)
    expect(asked()).toMatchObject({ isOpen: true, isSent: false, times: times + 1 })
    asked().answer(from(3_000_00))
    await expect.poll(notice).toMatchObject({ kind: "stored" })
  })

  it("stores nothing when nobody says, and can be tried again as it was", async () => {
    send()
    await expect.poll(() => asked().isOpen).toBe(true)
    asked().answer(null)
    await expect.poll(notice).toMatchObject({ kind: "refused" })
    expect(asked().isOpen).toBe(false)
    expect(server.asked(removeEntry)).toHaveLength(1)
    const now = notice()
    if (now?.kind === "refused") now.onRetry?.()
    await expect.poll(() => asked().isOpen).toBe(true)
  })

  it("tells the form that sent it, which keeps what was typed", async () => {
    const refused = vi.fn()
    send({ refused })
    await expect.poll(() => asked().isOpen).toBe(true)
    asked().answer(null)
    await expect.poll(() => refused.mock.calls.length).toBe(1)
    expect(refused.mock.calls[0]).toEqual([
      expect.stringMatching(/^Not saved/),
      { mayBeStored: false },
    ])
    expect(notice()).toBeNull()
  })

  it("is let go when the app locks, with the names and amounts in it", async () => {
    send()
    await expect.poll(() => asked().isOpen).toBe(true)
    closeApp(client, "locked")
    expect(asked()).toMatchObject({ isOpen: false, question: null })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(notice()).toBeNull()
    expect(server.asked(removeEntry)).toHaveLength(1)
  })
})

describe("a goal that holds nothing any more", () => {
  it("is named, as nobody asked for it", async () => {
    server.on(removeEntry, () => saved(["Bike"]))
    send()
    await expect
      .poll(notice)
      .toMatchObject({ kind: "stored", message: "Deleted. Bike holds nothing now" })
  })

  it("is named after Undo, which asks as well", async () => {
    server.on(settingsContracts.undo, ({ fromGoals }) =>
      fromGoals === undefined ? ask() : { changeId: null, emptied: ["Trip"] },
    )
    make(client, undoOf(newId()))
    await expect.poll(() => asked().isOpen).toBe(true)
    asked().answer(from(2_000_00))
    await expect
      .poll(notice)
      .toMatchObject({ kind: "stored", message: "Undone. Trip holds nothing now", onUndo: null })
  })
})
