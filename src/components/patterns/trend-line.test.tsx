import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show, within } from "../../../tests/helpers/show"
import { TrendLine, type TrendPoint } from "./trend-line"

const pointsOf = (values: readonly (number | null)[]): TrendPoint[] =>
  values.map((value, at) => ({ value, name: `Month ${String(at)}` }))
const draw = (values: readonly (number | null)[]) => {
  show(<TrendLine title="Over time" points={pointsOf(values)} />)
  const { width } = within(document.body, "svg").getBoundingClientRect()
  const line = document.querySelector("[data-slot=line]")?.getAttribute("d") ?? null
  const end = document.querySelector("[data-slot=end]")
  return {
    ...{
      width,
      line,
      places: line?.match(/[\d.]+ [\d.]+/g)?.map((at) => at.split(" ").map(Number)),
    },
    end: end && [Number(end.getAttribute("cx")), Number(end.getAttribute("cy"))],
  }
}

it("goes from the first month to a dot at the last", () => {
  const { places, end, width } = draw([100, 200, 400])
  expect(places).toHaveLength(3)
  expect(places?.[2]).toEqual(end)
  expect(end?.[0]).toBeCloseTo(width - 7)
  // Zero is in it, so that twice as much stands twice as high.
  const [low = 0, middle = 0, high = 0] = places?.map(([, y]) => y ?? 0) ?? []
  expect((low - middle) * 2).toBeCloseTo(middle - high)
})

it("starts where something is known, and draws no zero before", () => {
  const { places, width } = draw([null, null, 300, 400])
  expect(places).toHaveLength(2)
  expect(places?.[0]?.[0]).toBeGreaterThan(width / 2)
  const rows = page.getByRole("row").elements()
  expect(rows.map((row) => row.textContent)).toEqual([
    "WhenAmount",
    ...["Month 0Not known", "Month 1Not known", "Month 2₹3", "Month 3₹4"],
  ])
})

it("goes below zero, over a line for it", () => {
  const { places } = draw([-500, 500])
  const zero = Number(document.querySelector("[data-slot=zero]")?.getAttribute("y1"))
  expect(places?.[0]?.[1]).toBeGreaterThan(zero)
  expect(places?.[1]?.[1]).toBeLessThan(zero)
  draw([0, 500])
  expect(document.querySelector("[data-slot=zero]")).toBeNull()
})

it("is a dot alone for one month, and empty without any", () => {
  expect(draw([null, 300]).end).not.toBeNull()
  const nothing = draw([null, null])
  expect([nothing.line, nothing.end]).toEqual([null, null])
  expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)
})

it("goes in steps between its months, up to the end", () => {
  show(
    <TrendLine
      title="Six months"
      points={[
        { name: "End of June", at: 0, value: 100, label: "Jul" },
        { name: "End of July", at: 0.5, value: 100, label: "Aug" },
        { name: "Now", at: 1, value: 300 },
      ]}
      steps={[
        { at: 0, value: 100 },
        { at: 0.75, value: 300 },
      ]}
    />,
  )
  const { width } = within(document.body, "svg").getBoundingClientRect()
  const line = document.querySelector("[data-slot=line]")?.getAttribute("d") ?? ""
  expect(line).toMatch(/^M7 [\d.]+H[\d.]+V[\d.]+H[\d.]+$/)
  const across = [...line.matchAll(/H([\d.]+)/g)].map(([, x]) => Number(x))
  expect(across[0]).toBeCloseTo(7 + 0.75 * (width - 14))
  expect(across[1]).toBeCloseTo(width - 7)
  const labels = [...document.querySelectorAll("svg text")]
  expect(labels.map((one) => one.textContent)).toEqual(["Jul", "Aug"])
  expect(Number(labels[1]?.getAttribute("x"))).toBeCloseTo(width / 2)
  expect(page.getByRole("row").elements()).toHaveLength(4)
})

it("steps begin where something is known", () => {
  show(
    <TrendLine
      title="Six months"
      points={[
        { name: "End of June", at: 0, value: null },
        { name: "Now", at: 1, value: 300 },
      ]}
      steps={[
        { at: 0, value: null },
        { at: 0.5, value: 300 },
      ]}
    />,
  )
  const { width } = within(document.body, "svg").getBoundingClientRect()
  const line = document.querySelector("[data-slot=line]")?.getAttribute("d") ?? ""
  expect(Number(/^M([\d.]+)/.exec(line)?.[1])).toBeCloseTo(width / 2)
})
