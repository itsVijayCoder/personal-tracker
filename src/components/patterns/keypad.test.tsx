import { beforeEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { Keypad, type KeypadKey } from "./keypad"
import { PinPad } from "./pin-pad"
import { ResponsiveSheet } from "./responsive-sheet"

const onKey = vi.fn<(key: KeypadKey) => void>()
const pressed = () => onKey.mock.calls.map(([key]) => key).join(" ")
const button = (name: string) => page.getByRole("button", { name, exact: true })

beforeEach(() => {
  onKey.mockClear()
})

it("gives the same for a tap and for the key of a computer", async () => {
  show(<Keypad onKey={onKey} />)
  for (const name of ["4", "Point", "5", "Add", "Take away", "Divide", "Delete last"])
    await userEvent.click(button(name))
  const tapped = pressed()
  expect(tapped).toBe("4 . 5 + - ÷ back")

  onKey.mockClear()
  await userEvent.keyboard("4,5+-/{Backspace}")
  expect(pressed()).toBe(tapped)
  onKey.mockClear()
  // There is no room for it on the keypad.
  await userEvent.keyboard("*")
  expect(pressed()).toBe("×")
})

it("counts two fast taps twice, at the moment the finger comes down", () => {
  show(<Keypad onKey={onKey} />)
  const five = button("5").element()
  for (const type of ["pointerdown", "pointerup", "click", "pointerdown", "pointerup", "click"])
    five.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, detail: type === "click" ? 1 : 0 }),
    )
  expect(pressed()).toBe("5 5")
  five.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2 }))
  expect(pressed()).toBe("5 5")
})

it("can be pressed with Enter, with the space bar, and by a screen reader", async () => {
  show(<Keypad onKey={onKey} />)
  button("7").element().focus()
  await userEvent.keyboard("{Enter}")
  await userEvent.keyboard(" ")
  button("7")
    .element()
    .dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }))
  expect(pressed()).toBe("7 7 7")
})

it("writes two zeros at once", async () => {
  show(<Keypad onKey={onKey} />)
  await userEvent.click(button("00"))
  expect(pressed()).toBe("0 0")
})

it("leaves alone what is typed in a field, and shortcuts of the browser", async () => {
  show(
    <>
      <input aria-label="Note" />
      <Keypad onKey={onKey} />
    </>,
  )
  await userEvent.type(page.getByRole("textbox"), "12+3")
  await expect.element(page.getByRole("textbox")).toHaveValue("12+3")
  ;(document.activeElement as HTMLElement).blur()
  await userEvent.keyboard("{Control>}5{/Control}")
  expect(pressed()).toBe("")
})

it("does not hear keys while a sheet covers it", async () => {
  show(
    <>
      <Keypad onKey={onKey} />
      <ResponsiveSheet open onOpenChange={vi.fn()} title="Date">
        <button>Today</button>
      </ResponsiveSheet>
    </>,
  )
  await expect.element(page.getByRole("dialog")).toBeVisible()
  await userEvent.keyboard("5")
  expect(pressed()).toBe("")
})

describe("beside the keys of the MPIN", () => {
  const onComplete = vi.fn<(pin: string) => void>()
  beforeEach(() => {
    onComplete.mockClear()
    show(
      <>
        <Keypad onKey={onKey} />
        <PinPad length={4} onComplete={onComplete} />
      </>,
    )
  })

  it("hears nothing of an MPIN", async () => {
    await userEvent.keyboard("4851")
    expect(onComplete.mock.calls).toEqual([["4851"]])
    expect(pressed()).toBe("")
  })

  it("hears what is typed while one of its own keys has the focus", async () => {
    button("Divide").element().focus()
    await userEvent.keyboard("4851")
    expect(pressed()).toBe("4 8 5 1")
    expect(onComplete).not.toHaveBeenCalled()
  })
})

it("leaves the focus where it is when a key is clicked, but not in a field", async () => {
  show(
    <>
      <button>Save</button>
      <input aria-label="Note" />
      <Keypad onKey={onKey} />
    </>,
  )
  const save = button("Save").element() as HTMLElement
  save.focus()
  await userEvent.click(button("5"))
  expect(document.activeElement).toBe(save)
  await userEvent.click(page.getByRole("textbox"))
  await userEvent.click(button("5"))
  expect(document.activeElement).toBe(document.body)
  expect(pressed()).toBe("5 5")
})
