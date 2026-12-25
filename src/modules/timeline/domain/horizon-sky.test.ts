import { describe, expect, it } from "vitest"
import { item, once, open, salary, snapshot } from "../../../../tests/fixtures/timeline"
import { horizonSky, type ItemState, monthlyPrice } from "."

const settings = { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" } as const

describe("the sky with a cushion of ₹10,000", () => {
  it.each([
    [7_433_00, 0],
    [5_000_00, 0],
    [2_500_00, 0.5],
    [0, 1],
  ])("at rest, with %i paise safe, is %d", (safe, warmth) => {
    expect(horizonSky(snapshot({ settings }), { safe })).toBe(warmth)
  })

  it.each([
    [40_000_00, 0],
    [32_500_00, 0],
    [25_000_00, 0.5],
    [17_500_00, 1],
    [-5_000_00, 1],
  ])("on a day with %i paise is %d", (balance, warmth) => {
    expect(horizonSky(snapshot({ settings }), { balance })).toBe(warmth)
  })
})

describe("the sky without a cushion", () => {
  const none = { ...settings, cushion: 0 }
  const sky = (items: readonly ItemState[], safe: number) =>
    horizonSky(snapshot({ settings: none, items }), { safe })

  it("uses a tenth of the monthly bills in its place", () => {
    // ₹22,000 of rent: 2,200, and half of that is fully clear.
    const rent = open(item(), salary(), once("2026-12-30"))
    expect([sky(rent, 0), sky(rent, 550_00), sky(rent, 1_100_00)]).toEqual([1, 0.5, 0])
  })

  it("stays clear without bills, and when they have ended", () => {
    expect(sky([], 0)).toBe(0)
    expect(sky(open(item({ endsOn: "2026-12-24" })), 0)).toBe(0)
    expect(sky(open(item({ endsOn: "2026-12-25" })), 0)).toBe(1)
  })
})

describe("the price of an item in a month", () => {
  it.each([
    [{ repeats: "month", every: 1, day: 5 }, 1_200_00],
    [{ repeats: "month", every: 3, day: 5 }, 400_00],
    [{ repeats: "year", every: 1, day: 5 }, 100_00],
    [{ repeats: "year", every: 2, day: 5 }, 50_00],
    // 52 weeks in twelve months.
    [{ repeats: "week", every: 1 }, 5_200_00],
    [{ repeats: "week", every: 2 }, 2_600_00],
    [{ repeats: "once" }, 0],
  ] as const)("%o", (rule, price) => {
    expect(monthlyPrice(item({ amount: 1_200_00, rule }))).toBe(price)
  })
})
