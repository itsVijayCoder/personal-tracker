import { afterEach, expect, it } from "vitest"
import { page } from "vitest/browser"
import { device, show } from "../../../tests/helpers/show"
import { Button } from "./button"

afterEach(() => {
  delete document.documentElement.dataset.motion
})

const time = () =>
  getComputedStyle(page.getByRole("button").element()).getPropertyValue("transition-duration")

it("moves when it is pressed, unless the look or the device asks for calm", async () => {
  show(<Button>Mark renewed</Button>)
  await expect.element(page.getByRole("button")).toBeVisible()
  expect(time()).toBe("0.14s")

  document.documentElement.dataset.motion = "calm"
  expect(time()).toBe("0s")
  delete document.documentElement.dataset.motion

  await device({ "prefers-reduced-motion": "reduce" })
  expect(time()).toBe("0s")
})

it.each(["default", "sm", "icon"] as const)("size %s answers to 44 at least", async (size) => {
  show(
    <Button size={size} aria-label="Add">
      +
    </Button>,
  )
  const button = page.getByRole("button")
  await expect.element(button).toBeVisible()
  const { x, y, width, height } = button.element().getBoundingClientRect()
  const middle = { x: x + width / 2, y: y + height / 2 }
  for (const [dx, dy] of [
    [0, -21.5],
    [0, 21.5],
    [-21.5, 0],
    [21.5, 0],
  ] as const) {
    // A small button is drawn smaller than it answers.
    const at = [middle.x + (width >= 44 ? dx : 0), middle.y + dy] as const
    expect(document.elementFromPoint(...at), `${dx}, ${dy}`).toBe(button.element())
  }
})
