import { useState } from "react"
import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { FormField } from "./form-field"
import { NameChips } from "./name-chips"

const submitted = vi.fn()

function Smaller() {
  const [names, setNames] = useState(["Lunch", "Dinner", "Coffee"])
  const [typed, setTyped] = useState("")
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submitted()
      }}
    >
      <FormField label="Smaller categories">
        <NameChips
          names={names.map((name) => ({ id: name, name }))}
          typed={typed}
          onType={setTyped}
          onAdd={() => {
            setNames([...names, typed])
            setTyped("")
          }}
          onRemove={(id) => {
            setNames(names.filter((name) => name !== id))
          }}
          placeholder="Add one"
        />
      </FormField>
    </form>
  )
}
const field = page.getByRole("textbox", { name: "Smaller categories" })
const chips = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((chip) => chip.textContent)

it("adds with Enter or with the button, and goes on in the field", async () => {
  submitted.mockClear()
  show(<Smaller />)
  await userEvent.fill(field, "Snacks")
  await userEvent.keyboard("{Enter}")
  expect(chips()).toEqual(["Lunch", "Dinner", "Coffee", "Snacks"])
  await userEvent.fill(field, "Tea")
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }))
  expect(chips()).toHaveLength(5)
  expect(document.activeElement).toBe(field.element())
  await expect.element(field).toHaveValue("")
  expect(submitted).not.toHaveBeenCalled()
})

it("adds nothing without a name", async () => {
  show(<Smaller />)
  await userEvent.fill(field, "  ")
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }))
  expect(chips()).toHaveLength(3)
})

it("removes one, and leaves the focus beside it", async () => {
  show(<Smaller />)
  const remove = (name: string) => page.getByRole("button", { name: `Remove ${name}` })
  await userEvent.click(remove("Dinner"))
  expect(chips()).toEqual(["Lunch", "Coffee"])
  expect(document.activeElement).toBe(remove("Coffee").element())
  await userEvent.keyboard("{Enter}")
  expect(document.activeElement).toBe(field.element())
})
