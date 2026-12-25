import { afterEach, expect, it } from "vitest"
import { page } from "vitest/browser"
import { rupees } from "@/shared/money"
import { device, show, within } from "../../../tests/helpers/show"
import { setPreferences } from "../preferences/preferences"
import { AnimatedAmount } from "./animated-amount"

afterEach(() => {
  setPreferences({ hidden: false })
})

const place = page.getByTestId("amount")
const seen = () => within(place.element(), "[aria-hidden=true]").textContent

function draw(value: number) {
  show(
    <p data-testid="amount">
      <AnimatedAmount value={rupees(value)} />
    </p>,
  )
}

/** Every text that is drawn until the sum stands still. */
async function watch(change: () => void, until: string) {
  const texts: string[] = []
  const start = performance.now()
  const observer = new MutationObserver(() => texts.push(seen()))
  observer.observe(place.element(), { subtree: true, childList: true, characterData: true })
  change()
  await expect.poll(seen).toBe(until)
  observer.disconnect()
  return { texts, took: performance.now() - start }
}

it("starts at its value, without counting", () => {
  draw(7433)
  expect(seen()).toBe("₹7,433")
})

it("counts to a new value in whole rupees, and ends exactly on it", async () => {
  draw(7433)
  const { texts, took } = await watch(() => {
    draw(8082.5)
  }, "₹8,082.50")
  expect(texts.length).toBeGreaterThan(5)
  expect(texts.slice(0, -1).filter((text) => text.includes("."))).toEqual([])
  expect(took).toBeGreaterThan(600)
})

it("does not count when it is drawn again with the same value", async () => {
  draw(7433)
  const { texts } = await watch(() => {
    draw(7433)
  }, "₹7,433")
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(texts).toEqual([])
})

it("tells a screen reader the new value once, not every step", async () => {
  draw(7433)
  const heard = () => within(place.element(), ".sr-only").textContent
  draw(8082)
  await expect.poll(heard).toBe("₹8,082")
  expect(seen()).not.toBe("₹8,082")
})

it("changes at once in calm movement", async () => {
  await device({ "prefers-reduced-motion": "reduce" })
  draw(7433)
  const { texts } = await watch(() => {
    draw(8082)
  }, "₹8,082")
  // The old value for one frame at most, and nothing in between.
  expect(texts.length).toBeLessThanOrEqual(2)
  expect(texts.filter((text) => !["₹7,433", "₹8,082"].includes(text))).toEqual([])
})

it("does not count while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  draw(7433)
  const { texts } = await watch(() => {
    draw(8082)
  }, "₹••••")
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(texts).toEqual([])
  expect(place.element().textContent).toBe("₹••••hidden")
})
