import { useState } from "react"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { device, show } from "../../../tests/helpers/show"
import { type WalletCard, WalletStack } from "./wallet-stack"

const colours = ["ink", "blue", "steel", "indigo", "teal", "violet", "plum", "clay"] as const
const cards: WalletCard[] = Array.from({ length: 12 }, (_, at) => ({
  id: String(at),
  name: `Account ${String(at)}`,
  icon: "bank",
  type: "Bank account",
  colour: colours[at % 8] ?? "ink",
  balance: `₹${String(at)}`,
  amount: at * 100,
  note: "Counted in safe to spend",
}))
function Example({ of = cards }: { of?: WalletCard[] }) {
  const [id, setId] = useState("0")
  return <WalletStack label="Your accounts" cards={of} value={id} onChange={setId} />
}
const buttons = () => page.getByRole("button").elements()
const card = (name: string) => page.getByRole("button", { name, exact: false })
/** What a finger would press there. */
const onTopOf = (element: Element, down: number) => {
  const { left, top } = element.getBoundingClientRect()
  return document.elementFromPoint(left + 60, top + down)?.closest("button")
}

it("reaches each of twelve accounts with the keyboard, and shows where the focus is", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(<Example />)
  const reached = new Set<string>()
  for (let at = 0; at < 12; at++) {
    await userEvent.keyboard("{Tab}")
    const { activeElement } = document
    reached.add(activeElement?.textContent ?? "")
    const ring = activeElement?.querySelector("[data-slot=wallet-name]")
    expect(ring && getComputedStyle(ring).outlineStyle).toBe("solid")
    // The strip with the name is never under the next card.
    expect(activeElement && onTopOf(activeElement, 24)).toBe(activeElement)
  }
  expect(reached.size).toBe(12)
})

it("puts the chosen one in front, whole, and keeps the focus on it", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  show(<Example />)
  await expect.element(card("Account 0")).toHaveAttribute("aria-pressed", "true")
  card("Account 7").element().focus()
  await userEvent.keyboard("{Enter}")
  const chosen = card("Account 7")
  await expect.element(chosen).toHaveAttribute("aria-pressed", "true")
  await expect
    .element(chosen)
    .toHaveTextContent("Account 7 Bank account ₹7 Counted in safe to spend")
  expect(document.activeElement).toBe(chosen.element())
  for (const down of [24, 90, 160]) expect(onTopOf(chosen.element(), down)).toBe(chosen.element())
  const lowest = Math.max(...buttons().map((button) => button.getBoundingClientRect().top))
  expect(chosen.element().getBoundingClientRect().top).toBe(lowest)
})

it("shows one account alone without a strip", () => {
  show(<Example of={cards.slice(0, 1)} />)
  const [only] = buttons()
  const { height = 0 } = only?.getBoundingClientRect() ?? {}
  expect(only?.parentElement?.getBoundingClientRect().height).toBe(height)
})
