import { beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences, usePreferences } from "@/components/preferences/preferences"
import { useNotice } from "@/client/stores/notice"
import { show } from "../../tests/helpers/show"
import { Notices } from "./notices"

const button = (name: string) => page.getByRole("button", { name })
const stored = (onUndo: () => void) =>
  ({ kind: "stored", message: "Gym cancelled", onUndo }) as const

beforeEach(() => {
  setPreferences(usePreferences.getInitialState())
  useNotice.setState({ notice: null })
})

it("shows a change that was stored before it was there, and undoes it", async () => {
  const onUndo = vi.fn()
  useNotice.setState({ notice: stored(onUndo) })
  show(<Notices />)
  await expect.element(page.getByText("Gym cancelled").first()).toBeVisible()
  await userEvent.click(button("Undo"))
  expect(onUndo).toHaveBeenCalledOnce()
})

it("shows a refusal, and sends the change again", async () => {
  const onRetry = vi.fn()
  show(<Notices />)
  useNotice.setState({ notice: { kind: "refused", message: "Could not save just now.", onRetry } })
  await userEvent.click(button("Try again"))
  expect(onRetry).toHaveBeenCalledOnce()
})

it("takes the message away with the notice, as when the app is locked", async () => {
  show(<Notices />)
  useNotice.setState({ notice: stored(vi.fn()) })
  await expect.element(button("Undo")).toBeVisible()
  useNotice.setState({ notice: null })
  await expect.element(button("Undo")).not.toBeInTheDocument()
})

it("takes away what was said when amounts are hidden, and keeps a refusal", async () => {
  show(<Notices />)
  useNotice.setState({ notice: { ...stored(vi.fn()), message: "₹240 at Corner shop saved" } })
  await expect.element(button("Undo")).toBeVisible()
  setPreferences({ hidden: true })
  await expect.element(button("Undo")).not.toBeInTheDocument()
  expect(document.body.textContent).not.toContain("₹240")

  setPreferences({ hidden: false })
  useNotice.setState({ notice: { kind: "refused", message: "Not today.", onRetry: vi.fn() } })
  await expect.element(button("Try again")).toBeVisible()
  setPreferences({ hidden: true })
  await expect.element(button("Try again")).toBeVisible()
})

it("names a goal that holds nothing now, but not while amounts are hidden", async () => {
  show(<Notices />)
  const notice = { ...stored(vi.fn()), message: "Undone", emptied: ["Bike", "Trip"] }
  useNotice.setState({ notice })
  const said = "Undone. Bike holds nothing now. Trip holds nothing now"
  await expect.element(page.getByText(said).first()).toBeVisible()
  setPreferences({ hidden: true })
  await expect.element(button("Undo")).not.toBeInTheDocument()
  useNotice.setState({ notice: { ...notice } })
  await expect.element(button("Undo")).toBeVisible()
  expect(document.body.textContent).toContain("Undone")
  expect(document.body.textContent).not.toContain("Bike")
})
