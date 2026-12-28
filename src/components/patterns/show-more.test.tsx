import { expect, it, vi } from "vitest"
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

it("goes on with older ones that are not there yet, and stays open", async () => {
  const load = vi.fn()
  const drawOf = (count: number, hasOlder: boolean, why: string | null = null) => (
    <ShowMore
      items={list(count)}
      total={5}
      {...(hasOlder && { older: { label: "Show older entries", why, load } })}
    >
      {({ name }) => <ListRow title={name} />}
    </ShowMore>
  )
  show(drawOf(4, true))
  // All of them are counted, also those that are not there.
  await userEvent.click(page.getByRole("button", { name: "Show all 5" }))
  expect(names()).toHaveLength(4)
  await userEvent.click(page.getByRole("button", { name: "Show older entries" }))
  expect(load).toHaveBeenCalledOnce()

  show(drawOf(4, true, "No connection."))
  await expect.element(page.getByRole("alert")).toHaveTextContent("No connection.")
  await userEvent.click(page.getByRole("button", { name: "Try again" }))
  expect(load).toHaveBeenCalledTimes(2)

  show(drawOf(5, false))
  await expect.poll(() => document.activeElement?.textContent).toBe("Row 5")
  await expect.element(page.getByRole("button", { name: "Show fewer" })).toBeVisible()
})

it("does not say how many there are when nobody knows it", () => {
  show(
    <ShowMore items={list(4)} older={{ label: "Older", why: null, load: () => undefined }}>
      {({ name }) => <ListRow title={name} />}
    </ShowMore>,
  )
  expect(page.getByRole("button").element().textContent).toBe("Show more")
})
