import { afterEach, expect, it } from "vitest"
import { page } from "vitest/browser"
import { setPreferences, usePreferences } from "@/components/preferences/preferences"
import { show, within } from "../../../tests/helpers/show"
import { LookPreview } from "./look-preview"

afterEach(() => {
  setPreferences(usePreferences.getInitialState())
})
const box = () => document.querySelector("[data-slot=look-preview]") ?? document.body

it("writes a figure the way it was chosen", async () => {
  show(<LookPreview />)
  expect(box().textContent).toContain("₹1,23,456")
  setPreferences({ sign: "$", grouping: "western" })
  await expect.poll(() => box().textContent).toContain("$123,456")
  setPreferences({ hidden: true })
  await expect.poll(() => box().textContent).toContain("••••")
  expect(box().textContent).not.toMatch(/\d/)
})

it("follows the sky and the buttons", () => {
  show(<LookPreview />)
  const drawn = () => [
    getComputedStyle(within(box(), "[data-slot=sky]")).backgroundImage,
    getComputedStyle(within(box(), "[data-slot=look-button]")).backgroundColor,
  ]
  const before = drawn()
  setPreferences({ sky: "dawn", buttons: "violet" })
  const [sky, button] = drawn()
  expect(sky).not.toBe(before[0])
  expect(button).not.toBe(before[1])
})

it("is a picture: nothing in it can be pressed or is read out", () => {
  show(<LookPreview />)
  expect(box()).toHaveAttribute("aria-hidden", "true")
  expect(page.getByRole("button").elements()).toEqual([])
  expect(box().querySelectorAll("a, button, input, [tabindex]")).toHaveLength(0)
})
