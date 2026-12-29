import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { MonthBars } from "./month-bars"

const names = ["September", "October", "November", "December"]
const Example = ({ values }: { values: readonly (number | null)[] }) => {
  const [value, setValue] = useState("December")
  return (
    <MonthBars
      title="Six months"
      months={values.map((amount, at) => {
        const name = names[at] ?? ""
        return { key: name, label: name.slice(0, 3), name, value: amount }
      })}
      {...{ value }}
      onChange={setValue}
    />
  )
}
const heights = () =>
  [...document.querySelectorAll<SVGPathElement>("[data-slot=bar]")].map((bar) =>
    Math.round(bar.getBBox().height),
  )

it("has a bar for each month on one scale, and none where nothing is", () => {
  show(<Example values={[null, 100, 0, 400]} />)
  const [october = 0, december = 0] = heights()
  expect(heights()).toHaveLength(2)
  expect(Math.abs(october * 4 - december)).toBeLessThanOrEqual(4)
  const rows = page.getByRole("row").elements()
  expect(rows.map((row) => row.textContent)).toEqual([
    "MonthAmount",
    ...["SeptemberNot known", "October₹1", "November₹0", "December₹4"],
  ])
})

it("draws no bar for more that came back than went out", () => {
  show(<Example values={[100, -300, 200]} />)
  const [first = 0, second = 0] = heights()
  expect(heights()).toHaveLength(2)
  // It does not make the others look larger either.
  expect(Math.abs(first * 2 - second)).toBeLessThanOrEqual(2)
  expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)
})

it("is chosen by a press and by the arrow keys", async () => {
  show(<Example values={[100, 200, 300, 400]} />)
  const month = (name: RegExp) => page.getByRole("radio", { name })
  await expect.element(month(/^December/)).toBeChecked()
  await userEvent.click(month(/^October/))
  await expect.element(month(/^October, ₹2/)).toBeChecked()
  await userEvent.keyboard("{ArrowRight}")
  await expect.element(month(/^November/)).toBeChecked()
  expect(document.querySelectorAll("[data-slot=bar][data-on]")).toHaveLength(1)
})

it("puts a line at an amount, also above every bar", async () => {
  show(
    <MonthBars
      title="Six months"
      months={[{ key: "a", label: "Dec", name: "December", value: 100 }]}
      value="a"
      onChange={() => undefined}
      guide={{ amount: 400, label: "Budget ₹4" }}
    />,
  )
  await expect.element(page.getByText("Budget ₹4")).toBeVisible()
  const line = Number(document.querySelector("[data-slot=guide] line")?.getAttribute("y1"))
  expect(line).toBeGreaterThan(0)
  const [bar = 0] = heights()
  const foot = document.querySelector("svg")?.getBoundingClientRect().height ?? 0
  expect(Math.abs(bar * 4 - (foot - line))).toBeLessThanOrEqual(4)
})
