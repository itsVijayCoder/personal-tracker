import { beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { PinPad } from "./pin-pad"

const onComplete = vi.fn<(pin: string) => void>()

beforeEach(() => {
  onComplete.mockClear()
})

const says = () => page.getByRole("status").element().textContent
const filled = () => document.querySelectorAll("[data-filled]").length

it("takes six digits by tap and by keyboard, corrects the last one, then hands them over once", async () => {
  show(<PinPad length={6} onComplete={onComplete} />)
  await userEvent.click(page.getByRole("button", { name: "4" }))
  await userEvent.keyboard("829")
  await userEvent.click(page.getByRole("button", { name: "Delete" }))
  expect(filled()).toBe(3)
  await userEvent.keyboard("{Backspace}517")
  expect(onComplete).not.toHaveBeenCalled()
  await userEvent.keyboard("3")
  expect(onComplete.mock.calls).toEqual([["485173"]])
  // More keys change nothing until there is an answer.
  await userEvent.keyboard("9")
  expect(onComplete).toHaveBeenCalledOnce()
})

it("never has the digits in the page, nor in a field that could suggest them", async () => {
  show(<PinPad length={6} onComplete={onComplete} />)
  const empty = document.body.innerHTML
  await userEvent.keyboard("48517")
  expect(filled()).toBe(5)
  // Another MPIN of the same length leaves the same page behind.
  const first = document.body.innerHTML
  expect(first).not.toBe(empty)
  await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}")
  await userEvent.keyboard("90263")
  expect(document.body.innerHTML).toBe(first)
  expect(document.querySelectorAll("input, textarea, [contenteditable], form")).toHaveLength(0)
  expect(says()).toContain("5 of 6")
})

it("starts again after a wrong MPIN, and says how many tries are left", async () => {
  show(<PinPad length={6} onComplete={onComplete} />)
  expect(says()).toContain("Enter your MPIN")
  await userEvent.keyboard("111112")
  show(<PinPad length={6} onComplete={onComplete} tries={4} />)
  expect(says()).toContain("Wrong MPIN. 4 tries left.")
  expect(filled()).toBe(0)
  await userEvent.keyboard("111113")
  expect(onComplete).toHaveBeenCalledTimes(2)
  show(<PinPad length={6} onComplete={onComplete} tries={1} />)
  expect(says()).toContain("Wrong MPIN. 1 try left.")
})

it("takes nothing any more when no try is left", async () => {
  show(<PinPad length={6} onComplete={onComplete} tries={0} />)
  expect(says()).toContain("MPIN is off on this phone. Use your fingerprint.")
  await userEvent.keyboard("111112")
  expect(filled()).toBe(0)
  await expect.element(page.getByRole("button", { name: "1" })).toBeDisabled()
})
