import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { show, within } from "../../../tests/helpers/show"
import { Meter } from "./meter"

const meter = page.getByRole("meter", { name: "Eating out" })

async function drawn(value: number, max: number) {
  show(<Meter label="Eating out" value={value} max={max} />)
  await Promise.all(document.getAnimations().map((animation) => animation.finished))
  const element = meter.element()
  const { width } = within(element, "[data-slot=meter-fill]").getBoundingClientRect()
  return {
    part: width / element.getBoundingClientRect().width,
    says: element.getAttribute("aria-valuetext"),
  }
}

it.each([
  [0, 4000, 0, "0%"],
  [1000, 4000, 0.25, "25%"],
  // 2900 / 10000 * 100 is 28.999999999999996.
  [2900, 10_000, 0.29, "29%"],
  // Not yet reached, so it does not say 100.
  [3999, 4000, 0.99975, "99%"],
  [4000, 4000, 1, "100%"],
  [4001, 4000, 1, "100%, over"],
  [9000, 4000, 1, "225%, over"],
  [500, 0, 1, "over"],
  [0, 0, 0, "0%"],
  [-200, 4000, 0, "0%"],
])("%d of %d", async (value, max, part, says) => {
  const found = await drawn(value, max)
  expect(found.part).toBeCloseTo(part, 2)
  expect(found.says).toBe(says)
})

it("says no number while amounts are hidden", () => {
  setPreferences({ hidden: true })
  show(<Meter label="Of the limit" value={30} max={100} />)
  const text = page.getByRole("meter").element().getAttribute("aria-valuetext")
  setPreferences({ hidden: false })
  expect(text).toBe("hidden")
})
