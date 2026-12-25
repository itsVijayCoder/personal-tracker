import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { ChoiceRow } from "./choice-row"

const options = [
  { value: "auto", label: "Auto" },
  { value: "day", label: "Day" },
  { value: "night", label: "Night" },
] as const

function Theme() {
  const [value, setValue] = useState<"auto" | "day" | "night">("auto")
  return <ChoiceRow label="Theme" value={value} onChange={setValue} options={options} />
}

const chosen = () => page.getByRole("radio", { checked: true }).element().textContent

it("is one group with a name, and one choice in it", async () => {
  show(<Theme />)
  await expect.element(page.getByRole("radiogroup", { name: "Theme" })).toBeVisible()
  expect(chosen()).toBe("Auto")
  await userEvent.click(page.getByRole("radio", { name: "Night" }))
  expect(chosen()).toBe("Night")
})

it("moves with the arrow keys, around the ends too", async () => {
  show(<Theme />)
  await userEvent.tab()
  expect(document.activeElement).toBe(page.getByRole("radio", { name: "Auto" }).element())
  await userEvent.keyboard("{ArrowRight}")
  expect(chosen()).toBe("Day")
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}")
  expect(chosen()).toBe("Night")
})
