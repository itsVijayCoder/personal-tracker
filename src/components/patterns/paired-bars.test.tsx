import { useState } from "react"
import { afterEach, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { show } from "../../../tests/helpers/show"
import { type BarPair, PairedBars } from "./paired-bars"

const pairs: BarPair[] = [
  { key: "10", label: "Oct", name: "October", values: null },
  { key: "11", label: "Nov", name: "November", values: [80_000_00, 100_00] },
  { key: "12", label: "Dec", name: "December", values: [0, 40_000_00] },
]
function Example({ own = pairs }: { own?: readonly BarPair[] }) {
  const [key, setKey] = useState("12")
  return (
    <PairedBars
      title="In and out"
      names={["Came in", "Went out"]}
      pairs={own}
      value={key}
      onChange={setKey}
    />
  )
}
const month = (name: string) => page.getByRole("radio", { name })
const bars = () => [...document.querySelectorAll<SVGGraphicsElement>("[data-slot=bar]")]

afterEach(() => {
  setPreferences({ hidden: false })
})

it("chooses a month by a press and by the keys, and says both amounts", async () => {
  show(<Example />)
  await expect.element(month("December, Came in ₹0, Went out ₹40,000")).toBeChecked()
  const november = month("November, Came in ₹80,000, Went out ₹100")
  await userEvent.click(november)
  await expect.element(november).toBeChecked()
  await userEvent.keyboard("{ArrowLeft}")
  await expect.element(month("October, Not known")).toBeChecked()
})

it("draws both on one scale, and nothing where nothing is known", () => {
  show(<Example />)
  const heights = bars().map((bar) => bar.getBBox().height)
  const [most = 0, small = 0, half = 0] = heights
  // Nothing came in in December, so there are three.
  expect(heights).toHaveLength(3)
  expect(half).toBeCloseTo(most / 2)
  expect(small).toBeGreaterThanOrEqual(2)
})

it("keeps its scale when more came back than went out", () => {
  const back = { key: "10", label: "Oct", name: "October", values: [0, -90_000_00] } as const
  show(<Example own={[back, ...pairs.slice(1)]} />)
  const [most = 0, , half = 0] = bars().map((bar) => bar.getBBox().height)
  expect(half).toBeCloseTo(most / 2)
})

it("has a table, and says no amount while they are hidden", () => {
  show(<Example />)
  const rows = () =>
    page
      .getByRole("row")
      .elements()
      .map((row) => row.textContent)
  expect(rows()).toEqual([
    "MonthCame inWent out",
    "OctoberNot knownNot known",
    "November₹80,000₹100",
    "December₹0₹40,000",
  ])
  setPreferences({ hidden: true })
  show(<Example />)
  expect(document.body.innerHTML).not.toMatch(/₹\d/)
})
