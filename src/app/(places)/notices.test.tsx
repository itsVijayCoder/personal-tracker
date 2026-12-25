import { beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { show } from "../../../tests/helpers/show"
import { Notices } from "./notices"

const button = (name: string) => page.getByRole("button", { name })
const stored = (onUndo: () => void) =>
  ({ kind: "stored", message: "Gym cancelled", onUndo }) as const

beforeEach(() => {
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
