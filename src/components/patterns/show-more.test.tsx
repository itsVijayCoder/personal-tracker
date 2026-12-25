import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { ListRow } from "./list-row"
import { ShowMore } from "./show-more"

const list = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `${index}`, name: `Row ${index + 1}` }))

const draw = (count: number) => {
  show(<ShowMore items={list(count)}>{({ name }) => <ListRow title={name} />}</ShowMore>)
}
const names = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((item) => item.textContent)

it("shows three, then opens the rest in place and moves the focus to the fourth", async () => {
  draw(5)
  expect(names()).toEqual(["Row 1", "Row 2", "Row 3"])

  await userEvent.click(page.getByRole("button", { name: "Show all 5" }))
  expect(names()).toHaveLength(5)
  expect(document.activeElement).toBe(page.getByRole("listitem").nth(3).element())

  await userEvent.click(page.getByRole("button", { name: "Show fewer" }))
  expect(names()).toHaveLength(3)
  expect(document.activeElement).toBe(page.getByRole("button").element())
})

it("has no button when three is all there is", () => {
  draw(3)
  expect(names()).toHaveLength(3)
  expect(page.getByRole("button").elements()).toEqual([])
})
