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
  // More keys change nothing until there is an answer, Delete neither.
  await userEvent.keyboard("9{Backspace}")
  expect(filled()).toBe(6)
  expect(onComplete).toHaveBeenCalledOnce()
  expect(says()).toContain("Checking")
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

it("starts again after every answer, also one that says the same, and keeps the focus", async () => {
  const wrong = "Wrong MPIN. 4 tries left."
  show(<PinPad length={6} onComplete={onComplete} />)
  expect(says()).toContain("Enter your MPIN")
  const three = page.getByRole("button", { name: "3" })
  three.element().focus()
  await userEvent.keyboard("111112")
  for (const attempt of [1, 2]) {
    show(<PinPad length={6} onComplete={onComplete} attempt={attempt} wrong={wrong} />)
    expect(says()).toContain(wrong)
    expect(filled()).toBe(0)
    await expect.element(three).toHaveFocus()
    await userEvent.keyboard("111113")
    expect(onComplete).toHaveBeenCalledTimes(attempt + 1)
  }
  expect(onComplete).toHaveBeenLastCalledWith("111113")
})

it("takes nothing any more when it is off, but still offers the other way", async () => {
  const onPress = vi.fn()
  const other = { face: "finger", label: "Use fingerprint", onPress }
  show(<PinPad length={6} onComplete={onComplete} wrong="MPIN is off." off other={other} />)
  expect(says()).toContain("MPIN is off.")
  await userEvent.keyboard("111112")
  expect(filled()).toBe(0)
  await expect.element(page.getByRole("button", { name: "1" })).toBeDisabled()
  await userEvent.click(page.getByRole("button", { name: "Use fingerprint" }))
  expect(onPress).toHaveBeenCalledOnce()
})
