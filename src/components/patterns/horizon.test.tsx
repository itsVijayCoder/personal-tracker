import { useState } from "react"
import { beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { device, show, within } from "../../../tests/helpers/show"
import { drag } from "../../../tests/helpers/touch"
import { Horizon, type HorizonDay } from "./horizon"

const amounts = [18_400, 18_400, 9_000, 9_000, 18_400, ...Array<number>(26).fill(60_000)]
const daysOf = (all: readonly number[], today = 0): HorizonDay[] =>
  all.map((amount, day) => ({
    ...{ amount, withAwaited: amount, sky: day === 0 ? today : amount < 10_000 ? 1 : 0 },
    name: `Day ${String(day)}, ${String(amount)}`,
  }))

let chosen: number[]
function Example({ all = amounts, sky = 0 }: { all?: readonly number[]; sky?: number }) {
  const [day, setDay] = useState(0)
  return (
    <div style={{ height: 2000 }}>
      <Horizon
        title="The days ahead"
        days={daysOf(all, sky)}
        value={day}
        onChange={(to) => {
          chosen.push(to)
          setDay(to)
        }}
        hint="Drag"
        isHintShown
      >
        <button
          onClick={() => {
            setDay(0)
          }}
        >
          Back
        </button>
        <output>{day}</output>
      </Horizon>
    </div>
  )
}

const slider = page.getByRole("slider", { name: "The days ahead" })
const now = () => Number(slider.element().getAttribute("aria-valuenow"))
const box = () => slider.element().getBoundingClientRect()
/** Where a day is on the screen. */
const xOfDay = (day: number) => box().left + 22 + (day * (box().width - 44)) / 30
const marker = () =>
  new DOMMatrix(getComputedStyle(within(document.body, "[data-slot=marker]")).transform)
/** The day under the marker, with its parts. */
const markedDay = () => (marker().e - 22) / ((box().width - 44) / 30)
const warmth = () => within(document.body, "[data-slot=sky]").style.getPropertyValue("--warmth")

beforeEach(() => {
  chosen = []
  document.body.style.touchAction = ""
})

it("is a slider that says its day and the amount", async () => {
  show(<Example />)
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 0, 18400")
  await expect.element(slider).toHaveAttribute("aria-valuemax", "30")
  slider.element().focus()
  await userEvent.keyboard("{ArrowRight}{ArrowRight}")
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Day 2, 9000")
  await userEvent.keyboard("{ArrowUp}{ArrowLeft}{ArrowDown}")
  expect(now()).toBe(1)
  await userEvent.keyboard("{End}{ArrowRight}")
  expect(now()).toBe(30)
  await userEvent.keyboard("{Home}{ArrowLeft}")
  expect(now()).toBe(0)
})

it("puts the marker at once where a key says", async () => {
  show(<Example />)
  slider.element().focus()
  await userEvent.keyboard("{ArrowRight}{ArrowRight}")
  expect(markedDay()).toBeCloseTo(2)
  expect(warmth()).toBe("1")
})

it("has the sky of now when only the figure changed and no day did", async () => {
  const still = () => new Promise((done) => setTimeout(done, 1000))
  show(<Example />)
  await still()
  expect(warmth()).toBe("0")
  show(<Example sky={0.6} />)
  await expect.poll(warmth).toBe("0.6")
  // Also in the middle of a movement of the line.
  const other = amounts.map((amount) => amount + 1_000)
  show(<Example all={other} sky={0.6} />)
  show(<Example all={other} sky={0.2} />)
  await expect.poll(warmth).toBe("0.2")
  await still()
  expect(warmth()).toBe("0.2")
})

it("is under the finger while it drags, and rests on the nearest day", async () => {
  show(<Example />)
  const y = box().top + 100
  const at: number[] = []
  const follow = (event: PointerEvent) => {
    // After the listener of the drag, which was there first.
    queueMicrotask(() => {
      at.push(marker().e + box().left - event.clientX)
    })
  }
  window.addEventListener(
    "pointerdown",
    () => {
      window.addEventListener("pointermove", follow)
    },
    { once: true },
  )
  await drag([xOfDay(0) + 5, y], [xOfDay(10.4), y])
  window.removeEventListener("pointermove", follow)
  expect(at.length).toBeGreaterThan(5)
  // The first moves can still be a tap.
  for (const away of at.slice(2)) expect(Math.abs(away)).toBeLessThan(0.6)
  await expect.poll(markedDay).toBeCloseTo(Math.round(markedDay()), 3)
  await expect.poll(now).toBe(Math.round(markedDay()))
  expect(within(document.body, "output").textContent).toBe(String(now()))
  // Each day on the way was shown, in order.
  expect(chosen).toEqual([...chosen].sort((a, b) => a - b))
})

it("goes to the day of a tap, and back when the page says so", async () => {
  show(<Example />)
  await userEvent.click(slider, { position: { x: 22 + 12 * ((box().width - 44) / 30), y: 60 } })
  await expect.poll(now).toBe(12)
  await expect.poll(markedDay).toBeCloseTo(12, 3)
  chosen = []
  await userEvent.click(page.getByRole("button", { name: "Back" }))
  await expect.poll(markedDay).toBeCloseTo(0, 3)
  // The page knows already, and hears of no day on the way.
  expect(chosen).toEqual([])
  expect(now()).toBe(0)
})

it("keeps the click of a drag to itself, and no other", async () => {
  const pressed = vi.fn()
  // As fast as a click that belongs to the drag would come.
  const press = (name: string) =>
    page
      .getByRole("button", { name })
      .element()
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
  show(
    <>
      <Example />
      <button onClick={pressed}>Elsewhere</button>
    </>,
  )
  const y = box().top + 100
  await drag([xOfDay(0) + 5, y], [xOfDay(10.4), y])
  const day = now()
  press("Back")
  expect(now()).toBe(day)
  await drag([xOfDay(10), y], [xOfDay(14.4), y])
  press("Elsewhere")
  expect(pressed).toHaveBeenCalledOnce()
})

it("lets a finger that goes up or down scroll the page", async () => {
  show(<Example />)
  const x = xOfDay(6)
  await drag([x, 330], [x + 8, 130])
  await expect.poll(() => document.scrollingElement?.scrollTop).toBeGreaterThan(50)
  expect(chosen).toEqual([])
  document.scrollingElement?.scrollTo(0, 0)
})

it("jumps in calm movement, and draws the line at once", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(<Example />)
  const line = within(document.body, "[data-slot=line]").querySelectorAll("path")[1]
  await expect.poll(() => line?.getAttribute("d")).toContain("Q")
  const drawn = line?.getAttribute("d")
  await new Promise((resolve) => setTimeout(resolve, 80))
  expect(line?.getAttribute("d")).toBe(drawn)
  await userEvent.click(slider, { position: { x: 22 + 9 * ((box().width - 44) / 30), y: 60 } })
  expect(markedDay()).toBeCloseTo(9, 3)
  expect(chosen).toEqual([9])
})

it("writes zero in the colour of what is behind it", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  const colour = () => getComputedStyle(page.getByText("Zero", { exact: true }).element()).fill
  const [few, many] = [Array<number>(5).fill(-5_000), Array<number>(26).fill(-9_000)]
  // Above the line at the end, so the ground is behind it.
  show(<Example all={[...few, ...Array<number>(26).fill(60_000)]} />)
  await expect.element(page.getByText("Zero", { exact: true })).toBeInTheDocument()
  const onGround = colour()
  show(<Example all={[...few, ...many]} />)
  const line = within(document.body, "[data-slot=zero] line")
  expect(colour()).toBe(getComputedStyle(line).stroke)
  expect(colour()).not.toBe(onGround)
})

it("keeps every value inside its room, and shows zero when something is below it", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(
    <Example
      all={[...Array<number>(15).fill(-5_000_00), ...Array<number>(16).fill(9_00_000_00)]}
    />,
  )
  await expect.element(page.getByText("Zero", { exact: true })).toBeInTheDocument()
  slider.element().focus()
  const heights = []
  for (const key of ["{Home}", "{End}"]) {
    await userEvent.keyboard(key)
    heights.push(marker().f)
  }
  const [low = 0, high = 0] = heights
  expect(high).toBeGreaterThan(20)
  expect(low).toBeGreaterThan(high)
  expect(low).toBeLessThan(box().height - 40)
})

it("ticks for each day under the finger, where a phone can", async () => {
  const tick = vi.spyOn(navigator, "vibrate").mockReturnValue(true)
  show(<Example />)
  const y = box().top + 100
  await drag([xOfDay(1), y], [xOfDay(5), y])
  await expect.poll(now).toBeGreaterThan(3)
  expect(tick.mock.calls.length).toBeGreaterThan(2)
  tick.mockClear()
  await userEvent.click(page.getByRole("button", { name: "Back" }))
  expect(tick).not.toHaveBeenCalled()
  tick.mockRestore()
})
