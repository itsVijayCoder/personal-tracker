import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { device, show, within } from "../../../tests/helpers/show"
import { drag } from "../../../tests/helpers/touch"
import { Skyline, type SkylineDay } from "./skyline"

type Amounts = readonly (number | null)[]
const toCome = (count: number) => Array<null>(count).fill(null)
/** ₹10, ₹20 and so on up to the 20th day, nothing on the 5th, and 11 days to come. */
const amounts = [...Array.from({ length: 20 }, (_, at) => (at === 4 ? 0 : (at + 1) * 1000))]
const month: Amounts = [...amounts, ...toCome(11)]
const daysOf = (all: Amounts): SkylineDay[] =>
  all.map((amount, at) => ({
    ...{ amount, name: `Day ${String(at + 1)}` },
    isToday: amount !== null && all[at + 1] === null,
  }))

let chosen: number[]
function Example({ all = month, guide }: { all?: Amounts; guide?: number }) {
  const [day, setDay] = useState<number | null>(null)
  return (
    <div style={{ height: 2000 }}>
      <Skyline
        title="Everyday spending by day"
        days={daysOf(all)}
        value={day}
        onChange={(to) => {
          chosen.push(to)
          setDay(to)
        }}
        whole="Whole month"
        guide={guide === undefined ? undefined : { amount: guide, label: "Usual day" }}
      />
      <button
        onClick={() => {
          setDay(null)
        }}
      >
        Whole month
      </button>
    </div>
  )
}

const slider = page.getByRole("slider", { name: "Everyday spending by day" })
const says = () => slider.element().getAttribute("aria-valuetext")
const box = () => slider.element().getBoundingClientRect()
const slot = (count = 31) => (box().width - 44) / count
/** Where the middle of a day is on the screen. */
const xOfDay = (day: number, count = 31) => box().left + 22 + (day - 0.5) * slot(count)
const drawn = (what: string) => [
  ...slider.element().querySelectorAll<SVGGraphicsElement>(`[data-slot=${what}]`),
]
const tap = (day: number) =>
  userEvent.click(slider, { position: { x: xOfDay(day) - box().left, y: 90 } })

beforeEach(() => {
  chosen = []
})
afterEach(() => {
  setPreferences({ hidden: false })
})

it("is a slider that says the day and the amount, and the whole month before", async () => {
  show(<Example />)
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Whole month")
  await expect.element(slider).toHaveAttribute("aria-valuemin", "1")
  await expect.element(slider).toHaveAttribute("aria-valuemax", "20")
  slider.element().focus()
  // The first key takes today, wherever it leads.
  await userEvent.keyboard("{ArrowLeft}")
  expect(says()).toBe("Day 20, ₹200")
  await userEvent.keyboard("{ArrowLeft}{ArrowDown}")
  expect(says()).toBe("Day 18, ₹180")
  await userEvent.keyboard("{End}{ArrowRight}{ArrowUp}")
  expect(says()).toBe("Day 20, ₹200")
  await userEvent.keyboard("{Home}{ArrowLeft}")
  expect(says()).toBe("Day 1, ₹10")
  await expect.element(slider).toHaveAttribute("aria-valuenow", "1")
})

it("picks the same day by a tap, a drag and the keys", async () => {
  show(<Example />)
  await tap(8)
  const byTap = says()
  await userEvent.click(page.getByRole("button", { name: "Whole month" }))
  expect(says()).toBe("Whole month")
  chosen = []
  await drag([xOfDay(2), box().top + 90], [xOfDay(8), box().top + 90], 20)
  const byDrag = says()
  // Each day on the way was shown, once and in order.
  expect(chosen).toEqual([...new Set(chosen)].sort((a, b) => a - b))
  expect(chosen.length).toBeGreaterThan(4)
  slider.element().focus()
  await userEvent.keyboard("{End}" + "{ArrowLeft}".repeat(12))
  expect([byTap, byDrag, says()]).toEqual(Array(3).fill("Day 8, ₹80"))
})

it("stops at today, and at the first day that is known", async () => {
  show(<Example all={[...toCome(5), ...month.slice(5)]} />)
  await tap(28)
  expect(says()).toBe("Day 20, ₹200")
  await tap(2)
  expect(says()).toBe("Day 6, ₹60")
  slider.element().focus()
  await userEvent.keyboard("{Home}{ArrowLeft}")
  expect(says()).toBe("Day 6, ₹60")
})

it("draws nothing for a day that nobody knows, and a dot for one without spending", () => {
  show(<Example all={[...toCome(3), 0, -5000, 3000, ...toCome(4)]} />)
  expect(drawn("bar")).toHaveLength(1)
  expect(drawn("none")).toHaveLength(2)
  expect(drawn("to-come")).toHaveLength(4)
})

it.each([
  ["an empty month", [...Array<number>(12).fill(0), ...toCome(19)], 0],
  ["one day", [5000, ...toCome(30)], 1],
  ["only what came back", [-5000, -3000, 0, 0], 0],
  ["no day at all", toCome(30), 0],
])("draws %s", (_, all, bars) => {
  show(<Example all={all} />)
  expect(drawn("bar")).toHaveLength(bars)
  expect(slider.element().innerHTML).not.toMatch(/NaN|Infinity/)
})

it("shows small days beside one that is a hundred times larger", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(<Example all={[...Array<number>(20).fill(100_00), 10_000_00, ...toCome(10)]} />)
  const heights = drawn("bar").map((bar) => bar.getBBox().height)
  expect(Math.min(...heights)).toBeCloseTo(4)
  expect(Math.max(...heights)).toBeCloseTo(box().height - 26 - 14)
  for (const bar of drawn("bar")) expect(bar.getBBox().width).toBeGreaterThan(7)
})

it("marks the chosen day alone, and today while none is", async () => {
  show(<Example />)
  const solid = () => drawn("bar").flatMap((bar, at) => (bar.dataset.on === undefined ? [] : [at]))
  // The 5th has no bar.
  expect(solid()).toEqual([18])
  expect(drawn("pointer")).toHaveLength(0)
  await tap(3)
  expect(solid()).toEqual([2])
  const [pointer] = drawn("pointer")
  const { left = 0, width = 0 } = pointer?.getBoundingClientRect() ?? {}
  expect(left + width / 2).toBeCloseTo(xOfDay(3), 0)
})

it("draws the usual day where its amount is", () => {
  show(<Example guide={10_000} />)
  const line = within(document.body, "[data-slot=guide] line")
  expect(Number(line.getAttribute("y1"))).toBeCloseTo((14 + box().height - 26) / 2)
  expect(within(document.body, "[data-slot=guide] text").textContent).toBe("Usual day")
})

it("keeps a usual day above every bar inside the chart", () => {
  show(<Example all={[...Array<number>(8).fill(1_600), ...toCome(2)]} guide={2_000} />)
  const line = within(document.body, "[data-slot=guide] line")
  expect(Number(line.getAttribute("y1"))).toBeCloseTo(14)
})

it("has a table of the days that are known", () => {
  show(<Example all={[null, 0, 550_50, ...toCome(2)]} />)
  const rows = page.getByRole("row").elements()
  expect(rows.map((row) => row.textContent)).toEqual(["DayAmount", "Day 2₹0", "Day 3₹550.50"])
})

it("says no amount while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  show(<Example />)
  await tap(8)
  expect(says()).toBe("Day 8, ₹••••")
  expect(document.body.innerHTML).not.toMatch(/₹\d/)
})

it("ticks for each day under the finger, and lets one that goes up scroll the page", async () => {
  const tick = vi.spyOn(navigator, "vibrate").mockReturnValue(true)
  show(<Example />)
  await tap(4)
  expect(tick).not.toHaveBeenCalled()
  await drag([xOfDay(4), box().top + 90], [xOfDay(9), box().top + 90])
  expect(tick.mock.calls.length).toBeGreaterThan(2)
  chosen = []
  const y = box().top + 100
  await drag([xOfDay(12), y], [xOfDay(12) + 5, y - 90])
  await expect.poll(() => document.scrollingElement?.scrollTop).toBeGreaterThan(30)
  expect(chosen).toEqual([])
  document.scrollingElement?.scrollTo(0, 0)
  tick.mockRestore()
})
