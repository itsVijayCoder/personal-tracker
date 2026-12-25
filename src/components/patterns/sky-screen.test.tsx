import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { SkyCover, SkyScreen } from "./sky-screen"

it("gives the focus to a new title, so that a screen reader says which step it is", () => {
  show(<SkyScreen title="Choose an MPIN" foot={<button>Go on</button>} />)
  expect(document.activeElement?.textContent).toBe("Choose an MPIN")
  expect(document.title).toBe("Choose an MPIN · Personal tracker")
  page.getByRole("button").element().focus()
  show(<SkyScreen title="Save these codes" foot={<button>Go on</button>} />)
  expect(document.activeElement?.textContent).toBe("Save these codes")
})

it("covers everything at once, and lets go again", async () => {
  const atTheMiddle = () => getComputedStyle(cover()).visibility
  const cover = () => document.querySelector("[aria-hidden]") as Element
  show(<SkyCover on={false} />)
  expect(atTheMiddle()).toBe("hidden")
  show(<SkyCover on />)
  const { visibility, opacity, position, inset } = getComputedStyle(cover())
  expect({ visibility, opacity, position, inset }).toEqual({
    visibility: "visible",
    opacity: "1",
    position: "fixed",
    inset: "0px",
  })
  show(<SkyCover on={false} />)
  await expect.poll(atTheMiddle).toBe("hidden")
})
