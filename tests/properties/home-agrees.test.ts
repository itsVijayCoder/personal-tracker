import * as fc from "fast-check"
import { expect, it } from "vitest"
import { ahead, planBar } from "@/modules/timeline/domain"
import { cases, time } from "./check-rows"
import { card, secondCard } from "../fixtures/money"
import { aWorld } from "./money-world"

const isCard = (id: string | null) => id === card.id || id === secondCard.id

it.each(["now", "next"] as const)(
  "the figure, its lines, the sky and the line of Home agree, with cards paid from %s",
  time,
  async (mode) => {
    let compared = 0
    await fc.assert(
      fc.property(aWorld(mode), ({ world: { snapshot } }) => {
        const { safe, sky, days } = ahead(snapshot)
        const { amount, raw, cushion, window } = safe
        expect(safe.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(amount)
        expect(safe.lines.at(-1)?.of === "short-by").toBe(raw < 0)
        expect(safe.short === null).toBe(raw >= 0)

        // The bar of Plan is the same sum: it adds up to the money there is, unless bills and cards
        // alone are more, and nothing but the cushion shrinks before that.
        const { parts, held, over } = planBar(safe)
        const partOf = (name: string) => parts.find(({ of }) => of === name)?.amount
        expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBe(held + over)
        expect(parts.every((part) => part.amount >= 0)).toBe(true)
        expect(partOf("safe")).toBe(amount)
        expect(partOf("cushion")).toBe(Math.max(0, cushion + Math.min(0, raw)))
        expect(over > 0).toBe(raw + cushion < 0)

        // A figure of ₹0 is a warm sky, and a warm sky a figure of ₹0.
        if (cushion > 0) {
          expect(sky === 1).toBe(amount === 0)
          expect(sky === 0).toBe(amount * 2 >= cushion)
        }
        if (raw < 0) expect(sky).toBe(1)
        for (const day of days) if (day.balance < 0) expect(day.sky).toBe(1)

        // A payment that is planned to a card after its bill is due leaves on top of the bill, and
        // is set aside once. So the line can be lower then.
        const evenings = days.slice(0, window.days)
        const isPaidByHand = evenings
          .flatMap(({ movements }) => movements)
          .some((move) => move.of === "item" && isCard(move.item.toAccountId))
        if (isPaidByHand) return
        compared++
        // Whoever spends nothing never sees the line below what the figure promised.
        for (const { balance } of evenings) expect(balance).toBeGreaterThanOrEqual(raw + cushion)
      }),
      { numRuns: cases },
    )
    expect(compared).toBeGreaterThan(cases / 20)
  },
)
