import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show, within } from "../../../tests/helpers/show"
import { RangeBar } from "./range-bar"

const ranges = [
  { from: 15, name: "under" },
  { from: 18.5, name: "healthy", healthy: true },
  { from: 25, name: "over" },
  { from: 30, name: "well over" },
] as const

async function drawn(value: number) {
  show(<RangeBar label="BMI" value={value} ranges={ranges} max={35} />)
  await Promise.all(document.getAnimations().map((animation) => animation.finished))
  const element = page.getByRole("meter", { name: "BMI" }).element()
  const marker = within(element, "[data-slot=range-marker]").getBoundingClientRect()
  const { left, right, width } = element.getBoundingClientRect()
  return {
    whole: marker.left >= left - 0.01 && marker.right <= right + 0.01,
    at: (marker.left + marker.width / 2 - left) / width,
    says: element.getAttribute("aria-valuetext"),
  }
}

it.each([
  [26.5, 0.575, "26.5, over"],
  [18.5, 0.175, "18.5, healthy"],
  [12, 0, "12, under"],
  [50, 1, "50, well over"],
])("%d is at the right place, and in the right range", async (value, at, says) => {
  const found = await drawn(value)
  // At the ends it stands inside the bar, by half its width.
  expect(Math.abs(found.at - at)).toBeLessThan(0.01)
  expect(found.whole).toBe(true)
  expect(found.says).toBe(says)
})
