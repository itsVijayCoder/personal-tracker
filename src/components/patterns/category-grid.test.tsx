import { useState } from "react"
import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { CategoryGrid } from "./category-grid"

const long = "Everything about the children and their school"
const options = [
  { value: "food", label: "Food", icon: "food" },
  { value: "groceries", label: "Groceries", icon: "groceries" },
  { value: "bills", label: "Bills", icon: "bills" },
  { value: "subscription", label: "Subscriptions", icon: "subscription" },
  { value: "kids", label: long, icon: "kids" },
  { value: "fuel", label: "Fuel", icon: "fuel" },
  { value: "care", label: "Health", icon: "care" },
  { value: "ticket", label: "Fun", icon: "ticket" },
  { value: "other", label: "Other", icon: "other" },
] as const
const onNew = vi.fn()

function Grid({ height }: { height?: string }) {
  const [value, setValue] = useState<string | null>(null)
  return (
    <div style={{ height, display: "flex", flexDirection: "column", margin: -8 }}>
      <CategoryGrid
        label="Category"
        value={value}
        onChange={setValue}
        options={options}
        onNew={onNew}
      />
      <button
        onClick={() => {
          setValue("other")
        }}
      >
        A word picks Other
      </button>
    </div>
  )
}
const tiles = () => [
  ...page.getByRole("radio").elements(),
  page.getByRole("button", { name: "New" }).element(),
]
const names = () => tiles().map((tile) => tile.textContent)

it.each([360, 390])("stands four across at %i, with New at the end", async (width) => {
  await page.viewport(width, 844)
  show(<Grid />)
  const places = tiles().map((tile) => tile.getBoundingClientRect())
  expect(new Set(places.slice(0, 4).map(({ top }) => top)).size).toBe(1)
  expect(places[4]?.left).toBe(places[0]?.left)
  expect(places[4]?.top).toBeGreaterThan(places[0]?.top ?? 0)
  expect(names().at(-1)).toBe("New")
  expect(places.at(-1)?.left).toBeGreaterThan(places.at(-2)?.left ?? 0)
  for (const { width: wide, height } of places) expect(Math.min(wide, height)).toBeGreaterThan(44)
  await page.viewport(390, 844)
})

it("shortens a long name, which a screen reader still hears whole", async () => {
  show(<Grid />)
  const tile = page.getByRole("radio", { name: long })
  await expect.element(tile).toBeVisible()
  const name = tile.element().querySelector("[id]")
  expect(name?.scrollWidth).toBeGreaterThan(name?.clientWidth ?? 0)
  expect(tile.element().getBoundingClientRect().height).toBe(
    page.getByRole("radio", { name: "Food" }).element().getBoundingClientRect().height,
  )
})

// The letters of Linux are as wide as those of Verdana, which other computers have.
it.each(["inherit", "Verdana"])("shows the usual names whole, in the font %s", async (font) => {
  show(
    <div style={{ fontFamily: font }}>
      <Grid />
    </div>,
  )
  const expectWhole = (label: string) => {
    const name = page.getByRole("radio", { name: label }).element().querySelector("[id]")
    expect(name?.scrollWidth, label).toBeLessThanOrEqual(name?.clientWidth ?? 0)
  }
  for (const { label } of options) if (label !== long) expectWhole(label)
  // The chosen one is bolder.
  await userEvent.click(page.getByRole("radio", { name: "Subscriptions" }))
  expectWhole("Subscriptions")
})

it("is one choice, and leads to a new one", async () => {
  show(<Grid />)
  await userEvent.click(page.getByRole("radio", { name: "Bills" }))
  await expect.element(page.getByRole("radio", { name: "Bills" })).toBeChecked()
  await userEvent.click(page.getByRole("button", { name: "New" }))
  expect(onNew).toHaveBeenCalledOnce()
})

it("brings the one that a word has picked into sight", async () => {
  show(<Grid height="180px" />)
  const other = page.getByRole("radio", { name: "Other" })
  const scroller = page.getByRole("radiogroup").element().closest("[data-slot=category-grid]")
  const isInSight = () =>
    other.element().getBoundingClientRect().bottom <=
    (scroller?.getBoundingClientRect().bottom ?? 0)
  expect(isInSight()).toBe(false)
  await userEvent.click(page.getByRole("button", { name: "A word picks Other" }))
  await expect.poll(isInSight).toBe(true)
})
