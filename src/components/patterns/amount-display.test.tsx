import { afterEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { show } from "../../../tests/helpers/show"
import { AmountDisplay } from "./amount-display"

const amount = page.getByRole("textbox", { name: "Amount" })
const display = (written: string, value: number | null = null, says = "") => {
  show(
    <AmountDisplay written={written} amount={value} onEnter={() => undefined}>
      {says}
    </AmountDisplay>,
  )
}
const sizeOf = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize)

afterEach(() => {
  setPreferences({ sign: "₹", grouping: "indian", hidden: false })
})

describe("the amount", () => {
  it.each([
    ["", null, "₹0"],
    ["570", 570_00, "₹570"],
    ["123456", 1_23_456_00, "₹1,23,456"],
    // As far as it is typed.
    ["1570.", 1570_00, "₹1,570."],
    ["1570.5", 1570_50, "₹1,570.5"],
    ["1570.50", 1570_50, "₹1,570.50"],
    ["0.", 0, "₹0."],
  ])("of %j is shown as it is written", (written, value, text) => {
    display(written, value)
    expect(amount.element().textContent).toBe(text)
  })

  it("is the result of a sum, with the sum beside it", async () => {
    display("1570+120-20÷2", 1680_00)
    expect(amount.element().textContent).toBe("₹1,680")
    await expect.element(page.getByText("1,570 + 120 − 20 ÷ 2", { exact: true })).toBeVisible()
  })

  it("is not made up when the sum has no result", () => {
    display("100÷0")
    expect(amount.element().textContent).toBe("₹–")
  })

  it("follows the sign and the grouping that were chosen", () => {
    setPreferences({ sign: "$", grouping: "western" })
    display("1234567", 12_34_567_00)
    expect(amount.element().textContent).toBe("$1,234,567")
  })

  it("gets smaller when it is long, and never runs into what is said beside it", () => {
    display("570", 570_00, "Safe to spend: ₹6,863.")
    expect(sizeOf(amount.element())).toBe(50)
    display("9999999.99", 99_99_999_99, "Main bank shows only ₹500. Safe to spend: ₹0.")
    const [value, says] = [amount.element(), page.getByRole("status").element()].map((one) =>
      one.getBoundingClientRect(),
    )
    expect(sizeOf(amount.element())).toBeLessThan(40)
    expect(value?.right).toBeLessThanOrEqual(says?.left ?? 0)
    expect(says?.right).toBeLessThanOrEqual(366)
  })
})

it("says beside it what the entry will do, without moving anything", () => {
  display("570", 570_00)
  const before = amount.element().parentElement?.getBoundingClientRect().height
  display("570+1", 571_00, "Cash shows only ₹500. Safe to spend: ₹6,863.")
  expect(page.getByRole("status").element().textContent).toContain("Cash shows only")
  expect(amount.element().parentElement?.getBoundingClientRect().height).toBe(before)
})

it("saves with Enter while it has the focus", async () => {
  const onEnter = vi.fn()
  show(<AmountDisplay written="5" amount={5_00} onEnter={onEnter} />)
  await userEvent.tab()
  expect(document.activeElement).toBe(amount.element())
  await userEvent.keyboard("{Enter}")
  expect(onEnter).toHaveBeenCalledOnce()
})
