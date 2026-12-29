import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { Slider } from "./slider"

function Extra() {
  const [value, setValue] = useState(0)
  return (
    <>
      <Slider
        label="Extra"
        value={value}
        max={3_000}
        step={1_000}
        onChange={setValue}
        valueText={`${String(value)} rupees`}
      />
      <output>{value}</output>
    </>
  )
}
const slider = page.getByRole("slider", { name: "Extra" })
const says = (value: number) => expect.element(page.getByRole("status")).toHaveTextContent(value)

it("goes in steps by keys, from nothing to its end", async () => {
  show(<Extra />)
  await userEvent.click(slider)
  await userEvent.keyboard("{Home}")
  await says(0)
  await userEvent.keyboard("{ArrowRight}")
  await says(1_000)
  await expect.element(slider).toHaveAttribute("aria-valuetext", "1000 rupees")
  await userEvent.keyboard("{End}{ArrowRight}")
  await says(3_000)
  await userEvent.keyboard("{ArrowLeft}")
  await says(2_000)
})

it("is high enough for a finger", () => {
  show(<Extra />)
  expect(slider.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
})
