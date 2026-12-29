import { describe, expect, it } from "vitest"
import { bank, card, savings } from "../../../../tests/fixtures/money"
import { bill, holds, item, open, snapshot } from "../../../../tests/fixtures/timeline"
import { planBar, safeToSpend } from "."

/* Christmas Day 2026. Rent of ₹22,000 is due on 5 January, a card bill of ₹3,000 on the 8th. */

const rent = item({ startsOn: "2027-01-05" })
const settings = { cushion: 5_000_00 }
const barOf = (held: number, cushion = settings.cushion) => {
  const facts = snapshot({
    accounts: [holds(bank, held), holds(card, -3_000_00), holds(savings, 90_000_00)],
    items: open(rent),
    bills: [bill()],
  })
  return planBar(safeToSpend({ ...facts, settings: { ...facts.settings, cushion } }))
}
const amounts = (bar: ReturnType<typeof planBar>) =>
  Object.fromEntries(bar.parts.map(({ of, amount }) => [of, amount]))

describe("the bar of a plan", () => {
  it("says what the money there is, is for", () => {
    const bar = barOf(50_000_00)
    expect(amounts(bar)).toEqual({
      ...{ bills: 22_000_00, cards: 3_000_00, cushion: 5_000_00, safe: 20_000_00 },
    })
    expect(bar).toMatchObject({ held: 50_000_00, over: 0 })
  })

  it("lets the cushion shrink before anything else when it is short", () => {
    expect(amounts(barOf(27_000_00))).toEqual({
      ...{ bills: 22_000_00, cards: 3_000_00, cushion: 2_000_00, safe: 0 },
    })
  })

  it("says by how much bills and cards alone are more than there is", () => {
    const bar = barOf(20_000_00)
    expect(amounts(bar)).toEqual({ bills: 22_000_00, cards: 3_000_00, cushion: 0, safe: 0 })
    expect(bar.over).toBe(5_000_00)
  })
})
