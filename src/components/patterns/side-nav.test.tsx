import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { samplePlaces } from "../gallery/places"
import { SideNav } from "./side-nav"

it("gives every place 44 to press, and none of it twice", () => {
  show(<SideNav places={samplePlaces} path="/" onAdd={() => undefined} onLock={() => undefined} />)
  for (const link of page.getByRole("link").elements()) {
    const { left, top, height } = link.getBoundingClientRect()
    const middle = top + height / 2
    const answers = [-21.5, 21.5].map((away) => document.elementFromPoint(left + 60, middle + away))
    expect(answers).toEqual([link, link])
  }
})
