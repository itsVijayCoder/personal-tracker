import { afterEach, expect, it } from "vitest"
import { show } from "../../../tests/helpers/show"
import { GlanceTile, GlanceTiles } from "./glance-tile"

afterEach(() => {
  document.documentElement.style.fontSize = ""
})

const tile = { value: "12 days", note: "until car insurance ends", href: "/documents" }
/** Where each tile starts, in a room of some width. */
const places = (width: number) => {
  show(
    <div style={{ width }}>
      <GlanceTiles>
        <GlanceTile area="money" name="Money" {...tile} />
        <GlanceTile area="documents" name="Documents" {...tile} />
        <GlanceTile area="ideas" name="Ideas" {...tile} />
      </GlanceTiles>
    </div>,
  )
  const tiles = [...document.querySelectorAll("a")].map((one) => one.getBoundingClientRect())
  const [first] = tiles
  return tiles.map(({ left, top }) => [left > (first?.left ?? 0), top > (first?.top ?? 0)])
}

it("puts two beside each other, on a phone and where there is much room", () => {
  const two = [
    [false, false],
    [true, false],
    [false, true],
  ]
  expect(places(320)).toEqual(two)
  expect(places(600)).toEqual(two)
})

it("puts them below each other when a long name has no room beside another", () => {
  document.documentElement.style.fontSize = "200%"
  expect(places(350)).toEqual([
    [false, false],
    [false, true],
    [false, true],
  ])
})
