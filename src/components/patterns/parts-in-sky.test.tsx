import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { PartsInSky } from "./parts-in-sky"

const draw = (bills: number, safe: number) => {
  show(
    <PartsInSky
      label="What it is for"
      parts={[
        { key: "bills", label: "Bills", value: bills, colour: "part-1" },
        { key: "safe", label: "Safe", value: safe, colour: "part-4" },
      ]}
    />,
  )
}

it("names every part with its amount, and draws those that are there", async () => {
  draw(300_00, 100_00)
  const texts = page
    .getByRole("listitem")
    .elements()
    .map(({ textContent }) => textContent)
  expect(texts).toEqual(["Bills ₹300", "Safe ₹100"])
  await expect
    .element(page.getByRole("img"))
    .toHaveAccessibleName("What it is for: Bills 75%, Safe 25%")
})

it("has no bar of nothing", () => {
  draw(0, 0)
  expect(page.getByRole("img").elements()).toEqual([])
  expect(page.getByRole("listitem").elements()).toHaveLength(2)
})
