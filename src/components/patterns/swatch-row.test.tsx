import { useState } from "react"
import { afterEach, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { type Look, looks } from "@/shared/look"
import { show } from "../../../tests/helpers/show"
import { SwatchRow } from "./swatch-row"

const { dataset } = document.documentElement
afterEach(() => {
  delete dataset.sky
  delete dataset.buttons
})

const named = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const options = {
  sky: looks.sky.map((value) => ({ value, label: named(value) })),
  buttons: looks.buttons.map((value) => ({ value, label: named(value) })),
}

function Skies() {
  const [value, setValue] = useState<Look["sky"]>("blue")
  return <SwatchRow label="Sky" of="sky" value={value} onChange={setValue} options={options.sky} />
}

const tiles = () =>
  [...document.querySelectorAll("[data-slot=swatch]")].map((tile) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(tile)
    return `${backgroundColor} ${backgroundImage}`
  })

it("names each colour, and one is chosen by tap or key", async () => {
  show(<Skies />)
  const radio = (name: string) => page.getByRole("radio", { name, exact: true })
  await expect.element(radio("Blue")).toBeChecked()
  await userEvent.click(radio("Dawn"))
  await expect.element(radio("Dawn")).toBeChecked()
  await userEvent.keyboard("{ArrowRight}")
  await expect.element(radio("Slate")).toBeChecked()
  await expect.element(radio("Dawn")).not.toBeChecked()
})

it("shows every colour as it is, whichever one the app has now", () => {
  const nothing = () => undefined
  show(
    <>
      <SwatchRow label="Sky" of="sky" value="blue" onChange={nothing} options={options.sky} />
      <SwatchRow
        label="Buttons"
        of="buttons"
        value="ink"
        onChange={nothing}
        options={options.buttons}
      />
    </>,
  )
  const before = tiles()
  expect(new Set(before).size).toBe(8)
  Object.assign(dataset, { sky: "sea", buttons: "green" })
  expect(tiles()).toEqual(before)
})
