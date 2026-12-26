import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show, within } from "../../../tests/helpers/show"
import { ColourRow } from "./colour-row"
import type { Colour } from "./colours"

function Colours() {
  const [value, setValue] = useState<Colour>("blue")
  return <ColourRow label="Colour" value={value} onChange={setValue} />
}

it("offers the eight colours by name, and marks the chosen one with more than a colour", async () => {
  show(<Colours />)
  const names = page
    .getByRole("radio")
    .elements()
    .map((one) => one.textContent)
  expect(names).toEqual(["Ink", "Blue", "Steel", "Indigo", "Teal", "Violet", "Plum", "Clay"])

  const teal = page.getByRole("radio", { name: "Teal" })
  expect(teal.element().querySelector("svg")).toBeNull()
  await userEvent.click(teal)
  await expect.element(teal).toBeChecked()
  expect(within(teal.element(), "svg")).toBeVisible()
  await expect.element(page.getByRole("radio", { name: "Blue" })).not.toBeChecked()
})
