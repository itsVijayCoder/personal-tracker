import { afterEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { PageHeader } from "./page-header"

const back = page.getByRole("link", { name: "Back" })

/** Presses Back in a browser that says this, and tells whether the link itself was followed. */
async function pressBack(navigation: { canGoBack: boolean } | undefined) {
  vi.stubGlobal("navigation", navigation)
  const goBack = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
  show(<PageHeader title="Documents" back="/" />)
  let followed: boolean | undefined
  const watch = (event: Event) => {
    followed = !event.defaultPrevented
    event.preventDefault()
  }
  window.addEventListener("click", watch, { once: true })
  await userEvent.click(back)
  return { followed, wentBack: goBack.mock.calls.length === 1 }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("goes back to the page before", async () => {
  expect(await pressBack({ canGoBack: true })).toEqual({ followed: false, wentBack: true })
})

it.each([
  ["there is no page before", { canGoBack: false }],
  ["the browser cannot tell", undefined],
])("follows its link when %s", async (_, navigation) => {
  expect(await pressBack(navigation)).toEqual({ followed: true, wentBack: false })
})

it("offers More only inside the shell that has it", () => {
  show(<PageHeader title="Documents" />)
  expect(page.getByRole("button", { name: "More" }).query()).toBeNull()
})
