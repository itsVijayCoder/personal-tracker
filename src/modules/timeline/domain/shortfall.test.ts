import { describe, expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { formatAmount } from "@/shared/money"
import { today } from "../../../../tests/fixtures/timeline"
import { type Shortfall, shortfallText } from "."

const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const text = (change: Partial<Shortfall>) =>
  shortfallText(
    { amount: 3_000_00, date: "2026-12-29", because: "balance", cards: 0, ...change },
    today,
    write,
  )

describe("the sentence for a shortfall", () => {
  it.each<[DateKey, string]>([
    ["2026-12-25", "₹3,000 short today"],
    ["2026-12-29", "₹3,000 short on Tuesday"],
    ["2026-12-31", "₹3,000 short on Thursday"],
    // A week ahead, "Friday" could be today.
    ["2027-01-01", "₹3,000 short on 1 Jan"],
    ["2027-01-12", "₹3,000 short on 12 Jan"],
  ])("on %s", (date, expected) => {
    expect(text({ date })).toBe(expected)
  })

  it("names the cards when they are the reason", () => {
    expect(text({ because: "cards", cards: 1 })).toBe("₹3,000 short once your card is paid")
    expect(text({ because: "cards", cards: 2 })).toBe("₹3,000 short once your cards are paid")
  })
})
