import { afterEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { PageHeader } from "./page-header"

const back = page.getByRole("link", { name: "Back" })

/** Presses Back on a page, and tells whether the link itself was followed. */
async function pressBack() {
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
  vi.restoreAllMocks()
})

it("follows its link when no page of ours is before this one", async () => {
  expect(await pressBack()).toEqual({ followed: true, wentBack: false })
})

it("goes back to the page before, also when the address changed since", async () => {
  const start = window.location.href
  window.history.pushState({}, "", "?second")
  window.history.replaceState(null, "", "?changed")
  expect(await pressBack()).toEqual({ followed: false, wentBack: true })

  vi.restoreAllMocks()
  const back = new Promise((resolve) => {
    window.addEventListener("popstate", resolve, { once: true })
  })
  window.history.back()
  await back
  expect(window.location.href).toBe(start)
  expect(await pressBack()).toEqual({ followed: true, wentBack: false })
})

it("offers More only inside the shell that has it", () => {
  show(<PageHeader title="Documents" />)
  expect(page.getByRole("button", { name: "More" }).query()).toBeNull()
})
