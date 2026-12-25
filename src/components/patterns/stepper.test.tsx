import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { Stepper } from "./stepper"

const onChange = vi.fn()

function Weight({ start = 78.4, format }: { start?: number; format?: (value: number) => string }) {
  const [value, setValue] = useState(start)
  return (
    <Stepper
      label="Weight"
      value={value}
      onChange={(next) => {
        onChange(next)
        setValue(next)
      }}
      min={20}
      max={80}
      step={0.1}
      unit="kg"
      format={format ?? ((kg) => kg.toFixed(1))}
    />
  )
}

const field = page.getByRole("spinbutton", { name: "Weight" })
const more = page.getByRole("button", { name: "More" })
const less = page.getByRole("button", { name: "Less" })
const now = () => field.element().getAttribute("aria-valuenow")

describe("buttons", () => {
  it("goes one step up or down, without losing to rounding", async () => {
    show(<Weight />)
    await userEvent.click(more)
    await userEvent.click(more)
    await expect.element(field).toHaveValue("78.6")
    expect(now()).toBe("78.6")
    await userEvent.click(less)
    expect(now()).toBe("78.5")
  })

  it("stops at its limits, and says so", async () => {
    show(<Weight start={79.9} />)
    await userEvent.click(more)
    await expect.element(more).toHaveAttribute("aria-disabled", "true")
    onChange.mockClear()
    await userEvent.click(more, { force: true })
    expect(onChange).not.toHaveBeenCalled()
    expect(now()).toBe("80")
    await expect.element(less).not.toHaveAttribute("aria-disabled", "true")
  })

  it("repeats while it is held, up to the limit, and stops when it is let go", async () => {
    show(<Weight />)
    const button = more.element()
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    await expect.poll(now).toBe("79")
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }))
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    const stopped = Number(now())
    // The click at the end of a hold is no step of its own.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(Number(now())).toBe(stopped)

    await userEvent.click(more)
    expect(Number(now())).toBeCloseTo(stopped + 0.1)
  })
})

describe("typing", () => {
  const type = async (text: string) => {
    await userEvent.click(field)
    await userEvent.keyboard(text)
    await userEvent.keyboard("{Enter}")
  }

  it.each([
    ["76.2", "76.2"],
    ["76,2", "76.2"],
    ["70.26", "70.3"],
    ["500", "80"],
    ["1", "20"],
  ])("%s becomes %s", async (text, expected) => {
    show(<Weight />)
    await type(text)
    expect(now()).toBe(expected)
  })

  it.each(["", "abc", "7.6.2"])("keeps the value when %j is no number", async (text) => {
    show(<Weight />)
    await userEvent.click(field)
    await userEvent.keyboard(text === "" ? "{Backspace}" : text)
    await userEvent.tab()
    await expect.element(field).toHaveValue("78.4")
  })

  it("takes what was typed before the next button is pressed", async () => {
    show(<Weight />)
    await userEvent.click(field)
    await userEvent.keyboard("70")
    await userEvent.click(more)
    expect(now()).toBe("70.1")
  })

  it("steps with the arrow keys", async () => {
    show(<Weight />)
    await userEvent.click(field)
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}")
    expect(now()).toBe("78.5")
  })
})

it("reads and shows a value in its own words", async () => {
  show(<Weight start={30} format={(value) => `${Math.floor(value)} h ${(value % 1) * 60}`} />)
  await expect.element(field).toHaveValue("30 h 0")
  await expect.element(field).toHaveAttribute("aria-valuetext", "30 h 0 kg")
  await userEvent.click(field)
  await expect.element(field).toHaveValue("30")
})
