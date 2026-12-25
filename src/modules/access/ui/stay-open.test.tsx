import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { now } from "@/client/clock"
import { makeQueryClient } from "@/client/query-client"
import { useLock } from "@/client/stores/lock"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { accessContracts as routes, type LockAfter } from "../domain"
import { useGate } from "./gate"
import { stayOpen } from "./stay-open"

const second = 1000
const minute = 60 * second

let server: ReturnType<typeof fakeServer>
let visible: DocumentVisibilityState
let rules: { lockAfter: LockAfter | null; cover: boolean }
let stop = () => {}

const reports = () =>
  server.asked(routes.touch).map((input) => (input as { sinceTouch: number }).sinceTouch)
const isLocked = () => useLock.getState().state === "locked"
const covered = () => useGate.getState().covered
const pass = (time: number) => vi.advanceTimersByTimeAsync(time)
const press = () => window.dispatchEvent(new PointerEvent("pointerdown"))
const turn = (next: DocumentVisibilityState) => {
  visible = next
  document.dispatchEvent(new Event("visibilitychange"))
}

beforeEach(() => {
  vi.useFakeTimers()
  visible = "visible"
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible)
  rules = { lockAfter: 1, cover: true }
  server = fakeServer()
  server.on(routes.touch, () => ({ ok: true }))
  useLock.setState({ state: "open" })
  useGate.setState(useGate.getInitialState(), true)
  stop = stayOpen(makeQueryClient(), () => rules)
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("reports every half minute how long ago the last touch was", async () => {
  await pass(20 * second)
  press()
  await pass(50 * second)
  expect(reports()).toEqual([0, 10 * second, 40 * second])
})

it.each(["pointerdown", "pointermove", "touchmove", "wheel", "scroll", "keydown"])(
  "%s counts as a touch",
  async (sign) => {
    await pass(25 * second)
    window.dispatchEvent(new Event(sign))
    await pass(5 * second)
    expect(reports()).toEqual([0, 5 * second])
  },
)

it("locks after exactly five minutes without a touch, and tells the server", async () => {
  await pass(10 * second)
  press()
  await pass(5 * minute - 1)
  expect(isLocked()).toBe(false)
  await pass(1)
  expect(isLocked()).toBe(true)
  expect(useGate.getState()).toMatchObject({ untold: true, asksAtOnce: false })
})

it("covers the page while it is away, and opens it again after a short time", async () => {
  await pass(10 * second)
  turn("hidden")
  expect(covered()).toBe(true)
  // The time away counts from the moment of leaving.
  expect(reports()).toEqual([0, 10 * second])
  await pass(minute - 1)
  expect(reports()).toHaveLength(2)
  turn("visible")
  expect(covered()).toBe(false)
  expect(isLocked()).toBe(false)
  expect(reports()).toHaveLength(3)
})

it("locks when it was away for as long as was chosen, also without a connection", async () => {
  server.on(routes.touch, () => Promise.reject(new TypeError("Failed to fetch")))
  turn("hidden")
  await pass(minute)
  turn("visible")
  expect(isLocked()).toBe(true)
  expect(useGate.getState().asksAtOnce).toBe(true)
})

it("locks after five minutes without a touch, also when some of them were away", async () => {
  server.on(routes.touch, () => Promise.reject(new TypeError("Failed to fetch")))
  await pass(4 * minute + 40 * second)
  turn("hidden")
  await pass(20 * second)
  turn("visible")
  expect(isLocked()).toBe(true)
  expect(useGate.getState().asksAtOnce).toBe(true)
})

it("locks a computer that slept, though the first movement comes before any timer", () => {
  vi.setSystemTime(now() + 5 * minute)
  press()
  expect(isLocked()).toBe(true)
  // Those that follow at once change nothing any more.
  useLock.setState({ state: "open" })
  press()
  expect(isLocked()).toBe(false)
})

it("locks on leaving when that was chosen", () => {
  rules.lockAfter = 0
  turn("hidden")
  expect(isLocked()).toBe(true)
  expect(useGate.getState().untold).toBe(true)
})

it("leaves the page as it is when no cover is wanted", () => {
  rules.cover = false
  turn("hidden")
  expect(covered()).toBe(false)
})

it("covers a phone that loses the focus, but not a computer", () => {
  window.dispatchEvent(new Event("blur"))
  expect(covered()).toBe(false)
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList)
  window.dispatchEvent(new Event("blur"))
  expect(covered()).toBe(true)
  window.dispatchEvent(new Event("focus"))
  expect(covered()).toBe(false)
})

it("locks when the server says so, and keeps the page when it cannot be reached", async () => {
  server.on(routes.touch, () => Promise.reject(new TypeError("Failed to fetch")))
  await pass(30 * second)
  expect(isLocked()).toBe(false)
  server.on(routes.touch, () => refuse("locked", "Locked."))
  await pass(30 * second)
  await vi.waitFor(() => {
    expect(isLocked()).toBe(true)
  })
})

it("says nothing more after it was stopped", async () => {
  stop()
  await pass(10 * minute)
  turn("hidden")
  expect(reports()).toEqual([0])
  expect(isLocked()).toBe(false)
  expect(covered()).toBe(false)
})
