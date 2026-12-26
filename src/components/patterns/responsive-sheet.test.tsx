import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { device, show } from "../../../tests/helpers/show"
import { drag } from "../../../tests/helpers/touch"
import { ResponsiveSheet } from "./responsive-sheet"
import { showRefusal, showUndo, UndoToast } from "./undo-toast"

function Nested() {
  const [outer, setOuter] = useState(false)
  const [inner, setInner] = useState(false)
  return (
    <>
      <button
        onClick={() => {
          setOuter(true)
        }}
      >
        Open
      </button>
      <ResponsiveSheet open={outer} onOpenChange={setOuter} title="Outer" description="Says more">
        <button
          onClick={() => {
            setInner(true)
          }}
        >
          Open another
        </button>
        <input aria-label="Name" />
        <ResponsiveSheet open={inner} onOpenChange={setInner} title="Inner">
          <button>Inside</button>
        </ResponsiveSheet>
      </ResponsiveSheet>
    </>
  )
}

const opener = page.getByRole("button", { name: "Open", exact: true })
const outer = page.getByRole("dialog", { name: "Outer" })
const inner = page.getByRole("dialog", { name: "Inner" })
const box = () => outer.element().getBoundingClientRect()
/** Waits until nothing moves. */
const settled = () => Promise.all(document.getAnimations().map((animation) => animation.finished))

async function open() {
  show(<Nested />)
  await userEvent.click(opener)
  await expect.element(outer).toBeVisible()
  await settled()
}

afterEach(async () => {
  vi.restoreAllMocks()
  await page.viewport(390, 844)
})

it("takes away the Undo of the last change when it opens, as it would cover a button", async () => {
  show(
    <>
      <UndoToast />
      <Nested />
    </>,
  )
  showUndo({ message: "Old card closed", onUndo: () => undefined })
  await expect.element(page.getByText("Old card closed").first()).toBeVisible()
  await userEvent.click(opener)
  await expect.element(outer).toBeVisible()
  await expect.poll(() => page.getByText("Old card closed").elements()).toEqual([])

  // Nobody would know otherwise that something is not stored.
  showRefusal({ message: "Could not save just now.", onRetry: null })
  await userEvent.click(page.getByRole("button", { name: "Open another" }))
  await expect.element(inner).toBeVisible()
  await settled()
  expect(page.getByText("Could not save just now.").elements()).not.toEqual([])
})

describe("on a phone", () => {
  it("stands at the bottom, over the whole width", async () => {
    await open()
    expect(box()).toMatchObject({ left: 0, right: 390, bottom: 844 })
    expect(outer.element()).toHaveAccessibleDescription("Says more")
  })

  it("takes the focus in, and gives it back when Escape closes it", async () => {
    await open()
    expect(outer.element().contains(document.activeElement)).toBe(true)
    await userEvent.keyboard("{Escape}")
    await expect.element(outer).not.toBeInTheDocument()
    expect(document.activeElement).toBe(opener.element())
  })

  it("keeps the focus inside", async () => {
    await open()
    for (let press = 0; press < 6; press++) {
      await userEvent.tab()
      expect(outer.element().contains(document.activeElement)).toBe(true)
    }
  })

  it("closes only the top one with Escape", async () => {
    await open()
    await userEvent.click(page.getByRole("button", { name: "Open another" }))
    await expect.element(inner).toBeVisible()
    // Each has a scrim of its own. Without it the two would look like one.
    expect(document.querySelectorAll("[data-slot=drawer-overlay]")).toHaveLength(2)
    await userEvent.keyboard("{Escape}")
    await expect.element(inner).not.toBeInTheDocument()
    await expect.element(outer).toBeVisible()
    expect(outer.element().contains(document.activeElement)).toBe(true)
    await userEvent.keyboard("{Escape}")
    await expect.element(outer).not.toBeInTheDocument()
  })

  it("closes when it is pulled down", async () => {
    await open()
    await drag([195, box().top + 12], [195, 830])
    await expect.element(outer).not.toBeInTheDocument()
  })

  it("goes back up when it is pulled a little", async () => {
    await open()
    const { top } = box()
    // Slowly, so that it is no flick.
    await drag([195, top + 12], [195, top + 32], 20)
    await expect.poll(() => box().top).toBe(top)
    await expect.element(outer).toBeVisible()
  })

  it("closes with a tap outside", async () => {
    await open()
    await userEvent.click(document.body, { position: { x: 195, y: 40 }, force: true })
    await expect.element(outer).not.toBeInTheDocument()
  })

  it("has a button that closes it, for whoever cannot pull or tap outside", async () => {
    await open()
    const close = page.getByRole("button", { name: "Close" })
    close.element().focus()
    await userEvent.keyboard("{Enter}")
    await expect.element(outer).not.toBeInTheDocument()
  })

  it("stays above the keyboard of the phone", async () => {
    await open()
    await userEvent.click(page.getByRole("textbox", { name: "Name" }))
    const viewport = window.visualViewport
    if (viewport === null) throw new Error("no visual viewport")
    vi.spyOn(viewport, "height", "get").mockReturnValue(500)
    viewport.dispatchEvent(new Event("resize"))

    await expect.poll(() => Math.round(box().bottom)).toBe(500)
    const field = page.getByRole("textbox", { name: "Name" }).element().getBoundingClientRect()
    expect(field.bottom).toBeLessThanOrEqual(500)
    // The space for the keyboard is not counted twice.
    expect(box().height).toBeLessThan(300)
  })

  it("does not move in calm movement", async () => {
    await device({ "prefers-reduced-motion": "reduce" })
    show(<Nested />)
    await userEvent.click(opener)
    await expect.element(outer).toBeVisible()
    expect(document.getAnimations()).toEqual([])
  })
})

describe("on a desktop", () => {
  it("is a dialog in the middle, 420 wide, that cannot be pulled away", async () => {
    await page.viewport(1100, 800)
    await open()
    const { left, right, top, bottom, width } = box()
    expect(width).toBe(420)
    expect(left).toBe(1100 - right)
    expect(top).toBeCloseTo(800 - bottom, 0)

    await drag([550, top + 12], [550, 790])
    await settled()
    expect(box().top).toBe(top)
  })

  it("keeps what was typed when the screen becomes narrow", async () => {
    await page.viewport(1100, 800)
    await open()
    await userEvent.type(page.getByRole("textbox", { name: "Name" }), "Ravi")
    await page.viewport(390, 844)
    await expect.element(page.getByRole("textbox", { name: "Name" })).toHaveValue("Ravi")
  })

  it("fits a phone on its side that is as wide as a desktop", async () => {
    await page.viewport(932, 430)
    show(
      <ResponsiveSheet open onOpenChange={vi.fn()} title="Outer" size="full">
        <p>Little</p>
      </ResponsiveSheet>,
    )
    await expect.element(outer).toBeVisible()
    await settled()
    expect(box().top).toBeGreaterThanOrEqual(0)
    expect(box().bottom).toBeLessThanOrEqual(430)
  })
})
