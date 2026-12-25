import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { UndoToast, showUndo } from "./undo-toast"

const undo = page.getByRole("button", { name: "Undo" })

beforeEach(() => {
  // The four seconds pass only when a test says so. On a busy computer a real click can take longer.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
  show(<UndoToast />)
})
afterEach(() => {
  vi.useRealTimers()
})

it("says what changed, and undoes it once however often it is pressed", async () => {
  const onUndo = vi.fn()
  showUndo({ message: "₹649 freed before payday", onUndo })
  await expect.element(page.getByText("₹649 freed before payday").first()).toBeVisible()
  const button = undo.element()
  await userEvent.click(undo)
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

  await userEvent.click(undo)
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
