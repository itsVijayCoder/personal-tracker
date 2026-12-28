import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { type Locator, page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { hideToast, showRefusal, showUndo, UndoToast } from "./undo-toast"

const undo = page.getByRole("button", { name: "Undo" })

beforeEach(() => {
  // The four seconds pass when a test says so, and while Vitest waits for a click or for something to
  // appear: it moves this clock along with the real one.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
  show(<UndoToast />)
})
afterEach(() => {
  vi.useRealTimers()
})

/** A real click with the clock standing, so that no message goes away on a slow computer meanwhile. */
const press = async (button: Locator) => {
  vi.useRealTimers()
  await userEvent.click(button)
}

it("says what changed, and undoes it once however often it is pressed", async () => {
  const onUndo = vi.fn()
  showUndo({ message: "₹649 freed before payday", onUndo })
  await expect.element(page.getByText("₹649 freed before payday").first()).toBeVisible()
  const button = undo.element()
  await press(undo)
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  expect(onUndo).toHaveBeenCalledOnce()
  await expect.element(undo).not.toBeInTheDocument()
})

it("replaces the first with the second, whose Undo undoes the second", async () => {
  const first = vi.fn()
  const second = vi.fn()
  showUndo({ message: "Gym cancelled", onUndo: first })
  await expect.element(undo).toBeVisible()
  showUndo({ message: "Lunch deleted", onUndo: second })
  await expect.element(page.getByText("Lunch deleted").first()).toBeVisible()
  expect(undo.elements()).toHaveLength(1)
  expect(page.getByText("Gym cancelled").elements()).toEqual([])

  await press(undo)
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledOnce()
})

it("goes away by itself after four seconds, counted again for the second", async () => {
  // A mouse that rests on the toast keeps it, and the test before left it there.
  await userEvent.hover(document.body, { position: { x: 5, y: 5 } })
  const shown = () => undo.elements().length
  showUndo({ message: "Gym cancelled", onUndo: vi.fn() })
  await vi.advanceTimersByTimeAsync(3000)
  showUndo({ message: "Lunch deleted", onUndo: vi.fn() })
  await vi.advanceTimersByTimeAsync(3000)
  expect(shown()).toBe(1)
  await vi.advanceTimersByTimeAsync(1100)
  await expect.poll(shown).toBe(0)
})

it("has no button when nothing can be taken back, and none is left from the one before", async () => {
  showUndo({ message: "Gym cancelled", onUndo: vi.fn() })
  await expect.element(undo).toBeVisible()
  showUndo({ message: "Nothing to change", onUndo: null })
  await expect.element(page.getByText("Nothing to change").first()).toBeVisible()
  expect(undo.elements()).toEqual([])
})

it("gives ten seconds to read why something was not saved, and tries again once", async () => {
  await userEvent.hover(document.body, { position: { x: 5, y: 5 } })
  const onRetry = vi.fn()
  showRefusal({ message: "Could not save just now.", onRetry })
  const again = page.getByRole("button", { name: "Try again" })
  await vi.advanceTimersByTimeAsync(9000)
  await press(again)
  expect(onRetry).toHaveBeenCalledOnce()
  await expect.element(again).not.toBeInTheDocument()
})

it("leads to a page outside the app beside Undo, and leaves time to choose", async () => {
  await userEvent.hover(document.body, { position: { x: 5, y: 5 } })
  const link = { label: "Open cancel page", href: "https://films.example/cancel" }
  showUndo({ message: "Films ended here", onUndo: vi.fn(), link })
  await vi.advanceTimersByTimeAsync(9000)
  const shown = page.getByRole("link", { name: "Open cancel page" })
  await expect.element(shown).toHaveAttribute("href", link.href)
  await expect.element(shown).toHaveAttribute("rel", "noopener noreferrer")
  await expect.element(undo).toBeVisible()
})

it("leaves neither the link nor its ten seconds to the one that takes its place", async () => {
  await userEvent.hover(document.body, { position: { x: 5, y: 5 } })
  const link = { label: "Open cancel page", href: "https://films.example/cancel" }
  showUndo({ message: "Films ended here", onUndo: vi.fn(), link })
  await expect.element(page.getByRole("link")).toBeVisible()
  showUndo({ message: "Lunch deleted", onUndo: vi.fn() })
  await expect.element(page.getByText("Lunch deleted").first()).toBeVisible()
  expect(page.getByRole("link").elements()).toEqual([])
  await vi.advanceTimersByTimeAsync(4100)
  // From here the clock stands, so that only the four seconds can have ended it.
  vi.useRealTimers()
  await expect.element(undo).not.toBeInTheDocument()
})

it("can be taken away, as when the app is locked", async () => {
  showUndo({ message: "Gym cancelled", onUndo: vi.fn() })
  await expect.element(undo).toBeVisible()
  hideToast()
  await expect.element(undo).not.toBeInTheDocument()
})

it("stays while the mouse rests on it", async () => {
  showUndo({ message: "Gym cancelled", onUndo: vi.fn() })
  await expect.element(undo).toBeVisible()
  await userEvent.hover(undo)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(undo.elements()).toHaveLength(1)
})

it("can be reached and pressed with the keyboard", async () => {
  const onUndo = vi.fn()
  showUndo({ message: "Gym cancelled", onUndo })
  await expect.element(undo).toBeVisible()
  await userEvent.keyboard("{F6}")
  await userEvent.tab()
  if (document.activeElement !== undo.element()) await userEvent.tab()
  expect(document.activeElement).toBe(undo.element())
  await userEvent.keyboard("{Enter}")
  expect(onUndo).toHaveBeenCalledOnce()
})
