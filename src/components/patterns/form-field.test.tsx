import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { Input } from "@/components/ui/input"
import { show } from "../../../tests/helpers/show"
import { FormField } from "./form-field"

const draw = (error?: string) => {
  show(
    <FormField label="Name" note="As it is on the card" {...(error !== undefined && { error })}>
      <Input />
    </FormField>,
  )
}
const field = page.getByRole("textbox", { name: "Name" })

it("names its field", async () => {
  draw()
  await expect.element(field).toHaveAccessibleDescription("As it is on the card")
  await expect.element(field).not.toHaveAttribute("aria-invalid", "true")
})

it("announces an error, and links it to the field until it is gone", async () => {
  draw()
  // The place is there before the error, so that a screen reader notices what comes into it.
  const alert = page.getByRole("alert").element()
  expect(alert.textContent).toBe("")

  draw("Write a name")
  expect(page.getByRole("alert").element()).toBe(alert)
  expect(alert.textContent).toBe("Write a name")
  await expect.element(field).toHaveAttribute("aria-invalid", "true")
  await expect
    .element(field)
    .toHaveAccessibleDescription(expect.stringContaining("Write a name") as string)

  draw()
  expect(alert.textContent).toBe("")
  await expect.element(field).not.toHaveAttribute("aria-invalid", "true")
})
