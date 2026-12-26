import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { FormField } from "./form-field"
import { IconGrid } from "./icon-grid"

const icons = ["food", "coffee", "groceries"] as const

function Icons() {
  const [value, setValue] = useState<(typeof icons)[number]>("food")
  return (
    <FormField label="Icon">
      <IconGrid label="Icon" value={value} onChange={setValue} icons={icons} />
    </FormField>
  )
}

it("is one choice, and each icon has a word", async () => {
  show(<Icons />)
  await expect.element(page.getByRole("radiogroup", { name: "Icon" })).toBeVisible()
  await expect.element(page.getByRole("radio", { name: "Food" })).toBeChecked()
  await userEvent.click(page.getByRole("radio", { name: "Groceries" }))
  await expect.element(page.getByRole("radio", { name: "Groceries" })).toBeChecked()
  await expect.element(page.getByRole("radio", { name: "Food" })).not.toBeChecked()
})

it("moves with the arrow keys, and each is large enough to touch", async () => {
  show(<Icons />)
  await userEvent.tab()
  await userEvent.keyboard("{ArrowRight}")
  await expect.element(page.getByRole("radio", { name: "Coffee" })).toBeChecked()
  for (const icon of page.getByRole("radio").elements()) {
    const { width, height } = icon.getBoundingClientRect()
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
  }
})
