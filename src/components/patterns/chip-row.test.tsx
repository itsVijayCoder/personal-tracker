import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { ChipRow } from "./chip-row"

const names = ["Lunch", "Dinner", "Coffee", "Snacks", "Eating out with friends"]

function Row({ chips = names }: { chips?: string[] }) {
  const [value, setValue] = useState<string | null>(null)
  return (
    <ChipRow
      label="Smaller categories of Food"
      chips={chips.map((name) => ({ id: name, name }))}
      value={value}
      onPress={(id) => {
        setValue(id === value ? null : id)
      }}
    >
      <button>New</button>
    </ChipRow>
  )
}

it("holds as many as there are in one line, and scrolls only itself", () => {
  show(<Row />)
  const buttons = page.getByRole("button").elements()
  expect(new Set(buttons.map((one) => one.getBoundingClientRect().height)).size).toBeLessThan(3)
  expect(buttons.at(0)?.getBoundingClientRect().height).toBe(44)
  expect(document.documentElement.scrollWidth).toBe(390)
  const row = page.getByRole("group", { name: "Smaller categories of Food" }).element()
  expect(row.scrollWidth).toBeGreaterThan(row.clientWidth)
})

it("says which one is chosen, and lets it go again", async () => {
  show(<Row />)
  const lunch = page.getByRole("button", { name: "Lunch" })
  await userEvent.click(lunch)
  await expect.element(lunch).toHaveAttribute("aria-pressed", "true")
  await userEvent.click(lunch)
  await expect.element(lunch).toHaveAttribute("aria-pressed", "false")
})

it("brings all of a chip into sight when the keys reach one that peeks out", async () => {
  show(<Row />)
  const row = page.getByRole("group", { name: "Smaller categories of Food" }).element()
  const next = page.getByRole("button", { name: "Eating out with friends" }).element()
  await userEvent.click(page.getByRole("button", { name: "Snacks" }))
  const ends = () =>
    [row, next].map((one) => Math.round(one.getBoundingClientRect().right)) as [number, number]
  row.scrollLeft += next.getBoundingClientRect().left + 7 - ends()[0]
  expect(ends()[1]).toBeGreaterThan(ends()[0])
  await userEvent.keyboard("{Tab}")
  expect(document.activeElement).toBe(next)
  await expect.poll(() => ends()[1] - ends()[0]).toBeLessThanOrEqual(0)
})
