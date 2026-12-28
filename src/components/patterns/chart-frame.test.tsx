import { afterEach, expect, it } from "vitest"
import { page } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { show, within } from "../../../tests/helpers/show"
import { ChartFrame } from "./chart-frame"

afterEach(() => {
  setPreferences({ hidden: false })
})

const example = (
  <ChartFrame
    title="Everyday spending by day"
    table={{
      columns: ["Day", "Spent"],
      rows: [
        { name: "Monday 21 December", values: [550_50] },
        { name: "Tuesday 22 December", values: [null] },
      ],
    }}
  >
    <svg aria-hidden />
  </ChartFrame>
)
const cells = () =>
  page
    .getByRole("row")
    .elements()
    .map((row) => row.textContent)

it("says the same as its drawing in a table", async () => {
  show(example)
  await expect
    .element(page.getByRole("table", { name: "Everyday spending by day" }))
    .toBeInTheDocument()
  await expect
    .element(page.getByRole("rowheader", { name: "Monday 21 December" }))
    .toBeInTheDocument()
  expect(cells()).toEqual(["DaySpent", "Monday 21 December₹550.50", "Tuesday 22 DecemberNot known"])
})

it("takes no room, and never makes the page wider", () => {
  show(example)
  const { width, height } = within(document.body, ".sr-only").getBoundingClientRect()
  expect([width, height]).toEqual([1, 1])
  expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
})

it("hides its amounts where the others are hidden", () => {
  setPreferences({ hidden: true })
  show(example)
  expect(cells().join()).not.toMatch(/₹\d/)
})
