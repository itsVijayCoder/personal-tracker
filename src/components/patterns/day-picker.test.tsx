import { type ComponentProps, useState } from "react"
import { beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import type { DateKey } from "@/shared/date"
import { show } from "../../../tests/helpers/show"
import { DayPicker } from "./day-picker"

const onPick = vi.fn<(date: DateKey) => void>()
const onDone = vi.fn()
function Days({ ahead }: Pick<ComponentProps<typeof DayPicker>, "ahead">) {
  const [date, setDate] = useState<DateKey>("2026-12-25")
  const [typed, onType] = useState<string>()
  return (
    <DayPicker
      {...{ typed, onType }}
      {...(ahead && { ahead })}
      value={date}
      today="2026-12-25"
      onPick={(day) => {
        onPick(day)
        setDate(day)
      }}
      onDone={onDone}
    />
  )
}
const field = page.getByLabelText("Another day")

beforeEach(() => {
  onPick.mockClear()
  onDone.mockClear()
  show(<Days />)
})

it("offers today and the six days before it", async () => {
  const days = page.getByRole("button").elements()
  expect(days.map((day) => day.textContent)).toEqual([
    "Sat 19",
    "Sun 20",
    "Mon 21",
    "Tue 22",
    "Wed 23",
    "Thu 24",
    "Today 25",
  ])
  await expect
    .element(page.getByRole("button", { name: "Today 25" }))
    .toHaveAttribute("aria-pressed", "true")
  await userEvent.click(page.getByRole("button", { name: "Tue 22" }))
  expect(onPick).toHaveBeenLastCalledWith("2026-12-22")
  await expect.element(field).toHaveValue("2026-12-22")
  expect(onDone).toHaveBeenCalledOnce()
})

it("takes any day before", async () => {
  await userEvent.fill(field, "2026-11-30")
  expect(onPick).toHaveBeenLastCalledWith("2026-11-30")
  await expect.element(field).toHaveValue("2026-11-30")
  // The field may not be finished yet.
  expect(onDone).not.toHaveBeenCalled()
})

it("says so when a day is still to come, and picks nothing", async () => {
  await userEvent.fill(field, "2026-12-26")
  await expect.element(page.getByText("Choose today or a day before it.")).toBeVisible()
  expect(onPick).not.toHaveBeenCalled()
  await userEvent.fill(field, "")
  expect(onPick).not.toHaveBeenCalled()
})

it("takes a day to come where one can be planned, up to a last one", async () => {
  const ahead = {
    until: "2036-12-25",
    note: "It goes on your horizon.",
    error: "Too far.",
  } as const
  show(<Days ahead={ahead} />)
  await expect.element(page.getByText("It goes on your horizon.")).toBeVisible()
  await userEvent.fill(field, "2027-01-03")
  expect(onPick).toHaveBeenLastCalledWith("2027-01-03")
  onPick.mockClear()
  await userEvent.fill(field, "2036-12-26")
  await expect.element(page.getByRole("alert")).toHaveTextContent("Too far.")
  expect(onPick).not.toHaveBeenCalled()
})
