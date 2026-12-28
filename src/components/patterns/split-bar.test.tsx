import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { show } from "../../../tests/helpers/show"
import { SplitBar } from "./split-bar"

const colours = ["part-1", "part-2", "part-3", "part-4"] as const
const names = ["Bills", "Spending", "Goals", "Left"]

function draw(values: number[]) {
  show(
    <SplitBar
      label="This month"
      parts={values.map((value, index) => ({
        key: `${index}`,
        label: names[index] ?? "",
        value,
        colour: colours[index % 4] ?? "part-1",
      }))}
    />,
  )
  const element = page.getByRole("img").element()
  return {
    whole: element.getBoundingClientRect(),
    parts: [...element.children].map((part) => part.getBoundingClientRect()),
    texts: [...element.children].map((part) => part.textContent),
    says: element.getAttribute("aria-label"),
  }
}

it.each([
  [[50, 30, 15, 5]],
  [[1, 1, 1]],
  [[1_000_000, 1]],
  [[1, 1, 1_000_000_000, 1]],
  [[0, 7, 0, 7]],
])("%j fills the bar from end to end", (values) => {
  const { whole, parts } = draw(values)
  expect(parts).toHaveLength(values.filter((value) => value > 0).length)
  expect(parts[0]?.left).toBeCloseTo(whole.left)
  expect(parts.at(-1)?.right).toBeCloseTo(whole.right)
  for (const [index, part] of parts.entries()) {
    expect(part.width).toBeGreaterThanOrEqual(4)
    const next = parts[index + 1]
    if (next) expect(next.left - part.right).toBeCloseTo(2)
  }
})

it("says every part, also one of zero, in percents that make 100", () => {
  expect(draw([1, 1, 1, 0]).says).toBe("This month: Bills 34%, Spending 33%, Goals 33%, Left 0%")
  expect(draw([1_000_000, 1]).says).toBe("This month: Bills 100%, Spending less than 1%")
  expect(draw([0, 0]).says).toBe("This month: Bills 0%, Spending 0%")
})

it("writes a percent only where there is room for it", () => {
  expect(draw([80, 13, 7]).texts).toEqual(["80%", "", ""])
})

it("keeps its shape and loses its percents while amounts are hidden", () => {
  setPreferences({ hidden: true })
  const { parts, texts, says } = draw([80, 20])
  setPreferences({ hidden: false })
  expect(parts).toHaveLength(2)
  expect(texts).toEqual(["", ""])
  expect(says).toBe("This month: Bills, Spending")
})
