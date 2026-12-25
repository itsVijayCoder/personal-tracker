import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { CheckRow } from "./check-row"

function Asks() {
  const [saved, setSaved] = useState(false)
  return <CheckRow label="I have saved these" checked={saved} onChange={setSaved} />
}

it("is ticked by its words and by the keyboard, and says so", async () => {
  show(<Asks />)
  const box = page.getByRole("checkbox", { name: "I have saved these" })
  await expect.element(box).not.toBeChecked()
  await userEvent.click(page.getByText("I have saved these"))
  await expect.element(box).toBeChecked()
  box.element().focus()
  await userEvent.keyboard(" ")
  await expect.element(box).not.toBeChecked()
})
