import { afterEach, describe, expect, it, vi } from "vitest"
import { readStored, setPreferences, takeStored, usePreferences } from "./preferences"

const look = () => Object.fromEntries(Object.entries(document.documentElement.dataset))

afterEach(() => {
  setPreferences(usePreferences.getInitialState())
  for (const name of Object.keys(look())) document.documentElement.removeAttribute(`data-${name}`)
  localStorage.clear()
})

describe("preferences", () => {
  it("start as the spec says", () => {
    expect(readStored()).toEqual({
      theme: "auto",
      sky: "blue",
      buttons: "ink",
      motion: "full",
      sign: "₹",
      grouping: "indian",
      hidden: false,
    })
  })

  it("change the page at once and are found again on the next visit", () => {
    setPreferences({ theme: "night", sky: "sea", hidden: true })
    expect(look()).toMatchObject({ theme: "night", sky: "sea", buttons: "ink", motion: "full" })

    expect(usePreferences.getState()).toMatchObject({ theme: "night", hidden: true })
    expect(readStored()).toEqual(usePreferences.getState())
  })

  it("take what is stored for the owner, and nothing else of it", () => {
    const stored = { ...usePreferences.getInitialState(), sky: "dawn", hidden: true } as const
    takeStored(Object.assign({ lockAfter: 5 }, stored))
    expect(look()).toMatchObject({ sky: "dawn" })
    expect(readStored()).toEqual(stored)
    expect(localStorage.getItem("preferences")).not.toContain("lockAfter")
    expect(Object.keys(usePreferences.getState())).not.toContain("lockAfter")
  })

  it("lose only the choice that cannot be read", () => {
    localStorage.setItem("preferences", '{"theme":"pink","sky":"dawn","hidden":"yes"}')
    expect(readStored()).toMatchObject({ theme: "auto", sky: "dawn", hidden: false })
  })

  it.each(["not json", "null", "7"])("start afresh when the device holds %s", (text) => {
    localStorage.setItem("preferences", text)
    expect(readStored().theme).toBe("auto")
  })

  it("hold until the page is closed when the device keeps nothing", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    setPreferences({ theme: "day" })
    expect(usePreferences.getState().theme).toBe("day")
    expect(look()).toMatchObject({ theme: "day" })
    refuse.mockRestore()
  })
})
