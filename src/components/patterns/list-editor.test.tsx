import { useState } from "react"
import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { ListEditor } from "./list-editor"

interface Thing {
  id: string
  name: string
}
const things = (count: number): Thing[] =>
  Array.from({ length: count }, (_, index) => ({ id: `t${index + 1}`, name: `Thing ${index + 1}` }))

const saved = vi.fn<(ids: readonly string[]) => void>()
const edited = vi.fn<(item: Thing) => void>()
const added = vi.fn()

/** Keeps the order that the editor saves, as a page does. */
function Things({ start, groups }: { start: Thing[]; groups?: boolean }) {
  const [items, setItems] = useState(start)
  return (
    <ListEditor
      items={items}
      row={({ id }) => ({ note: `Note of ${id}`, value: id, tone: id === "t2" ? "off" : "plain" })}
      onAdd={added}
      onEdit={edited}
      onReorder={(ids) => {
        saved(ids)
        setItems(ids.flatMap((id) => items.filter((item) => item.id === id)))
      }}
      addLabel="New thing"
      empty="Nothing yet. Add the first one."
      {...(groups && {
        groups: [
          { title: "Odd", note: "One, three, five.", holds: ({ id }: Thing) => isOdd(id) },
          { title: "Even", note: "Two, four.", holds: ({ id }: Thing) => !isOdd(id) },
        ],
      })}
    />
  )
}
const isOdd = (id: string) => Number(id.slice(1)) % 2 === 1

const draw = (count: number, groups = false) => {
  saved.mockClear()
  edited.mockClear()
  added.mockClear()
  show(<Things start={things(count)} groups={groups} />)
}
const button = (name: string) => page.getByRole("button", { name, exact: true })
const names = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((item) => /Thing \d+/.exec(item.textContent)?.[0])
const focused = () => document.activeElement?.getAttribute("aria-label")

it("opens a row, and adds one", async () => {
  draw(3)
  await userEvent.click(page.getByRole("button", { name: /Thing 2/ }))
  expect(edited).toHaveBeenCalledExactlyOnceWith({ id: "t2", name: "Thing 2" })
  await userEvent.click(button("New thing"))
  expect(added).toHaveBeenCalledOnce()
})

it("says what to do when there is nothing, and has nothing to reorder", async () => {
  draw(0)
  await expect.element(page.getByText("Nothing yet. Add the first one.")).toBeVisible()
  expect(button("Reorder").elements()).toHaveLength(0)
  show(<Things key="one" start={things(1)} />)
  expect(button("Reorder").elements()).toHaveLength(0)
})

it("moves a row with the keyboard and keeps the focus on it", async () => {
  draw(4)
  await userEvent.click(button("Reorder"))
  button("Move Thing 1 down").element().focus()

  await userEvent.keyboard("{Enter}")
  expect(names()).toEqual(["Thing 2", "Thing 1", "Thing 3", "Thing 4"])
  expect(focused()).toBe("Move Thing 1 down")
  await expect.element(page.getByRole("status")).toHaveTextContent("Thing 1, 2 of 4")

  await userEvent.keyboard("{Enter}{Enter}")
  expect(names()).toEqual(["Thing 2", "Thing 3", "Thing 4", "Thing 1"])
  expect(focused(), "there is no further down").toBe("Move Thing 1 up")

  await userEvent.keyboard("{Enter}")
  expect(names()).toEqual(["Thing 2", "Thing 3", "Thing 1", "Thing 4"])
  expect(focused()).toBe("Move Thing 1 up")
})

it("cannot move the first up or the last down", async () => {
  draw(3)
  await userEvent.click(button("Reorder"))
  await expect.element(button("Move Thing 1 up")).toBeDisabled()
  await expect.element(button("Move Thing 1 down")).toBeEnabled()
  await expect.element(button("Move Thing 3 up")).toBeEnabled()
  await expect.element(button("Move Thing 3 down")).toBeDisabled()
})

it("saves once, however many steps it took", async () => {
  draw(3)
  await userEvent.click(button("Reorder"))
  await userEvent.click(button("Move Thing 3 up"))
  await userEvent.click(button("Move Thing 3 up"))
  await userEvent.click(button("Move Thing 1 down"))
  expect(saved).not.toHaveBeenCalled()

  await userEvent.click(button("Done"))
  expect(saved).toHaveBeenCalledExactlyOnceWith(["t3", "t2", "t1"])
  expect(names()).toEqual(["Thing 3", "Thing 2", "Thing 1"])
  expect(document.activeElement).toBe(button("Reorder").element())
})

it("saves nothing when everything is back where it was", async () => {
  draw(3)
  await userEvent.click(button("Reorder"))
  await userEvent.click(button("Move Thing 2 up"))
  await userEvent.click(button("Move Thing 2 down"))
  await userEvent.click(button("Done"))
  expect(saved).not.toHaveBeenCalled()
})

it("saves what was moved when the page is left without Done", async () => {
  draw(3)
  await userEvent.click(button("Reorder"))
  await userEvent.click(button("Move Thing 2 up"))
  show(null)
  expect(saved).toHaveBeenCalledExactlyOnceWith(["t2", "t1", "t3"])
})

it("keeps the rows that arrive or go while it is being ordered", async () => {
  draw(3)
  const editor = (items: Thing[]) => (
    <ListEditor
      items={items}
      row={() => ({})}
      onAdd={added}
      onEdit={edited}
      onReorder={saved}
      addLabel="New thing"
      empty=""
    />
  )
  show(editor(things(3)))
  await userEvent.click(button("Reorder"))
  await userEvent.click(button("Move Thing 3 up"))
  show(editor(things(4).slice(1)))
  expect(names()).toEqual(["Thing 3", "Thing 2", "Thing 4"])
  await userEvent.click(button("Done"))
  expect(saved).toHaveBeenCalledExactlyOnceWith(["t3", "t2", "t4"])
})

it("moves a row inside its group, and saves one order for all", async () => {
  draw(5, true)
  await expect.element(page.getByRole("heading", { name: "Odd" })).toBeVisible()
  expect(names()).toEqual(["Thing 1", "Thing 3", "Thing 5", "Thing 2", "Thing 4"])
  await userEvent.click(button("Reorder"))
  await expect.element(button("Move Thing 5 down")).toBeDisabled()
  await expect.element(button("Move Thing 2 up")).toBeDisabled()
  await userEvent.click(button("Move Thing 5 up"))
  await userEvent.click(button("Done"))
  expect(names()).toEqual(["Thing 1", "Thing 5", "Thing 3", "Thing 2", "Thing 4"])
  expect(saved).toHaveBeenCalledExactlyOnceWith(["t1", "t2", "t5", "t4", "t3"])
})

it("works for a list of 60 on the narrowest phone", async () => {
  await page.viewport(360, 740)
  draw(60)
  await userEvent.click(button("Reorder"))
  const last = button("Move Thing 60 up")
  await userEvent.click(last)
  await userEvent.click(last)
  expect(names().slice(-3)).toEqual(["Thing 60", "Thing 58", "Thing 59"])
  const { width, height, right } = last.element().getBoundingClientRect()
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
  expect(right).toBeLessThanOrEqual(360)
  // Done stays in reach at the end of a long list.
  const done = button("Done").element().getBoundingClientRect()
  expect(done.top).toBeGreaterThanOrEqual(0)
  expect(done.bottom).toBeLessThanOrEqual(740)
})
