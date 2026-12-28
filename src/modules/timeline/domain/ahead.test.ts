import { describe, expect, it } from "vitest"
import { bank, card } from "../../../../tests/fixtures/money"
import {
  type Given,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
  today,
} from "../../../../tests/fixtures/timeline"
import { ahead, isKnown, mainIncomeOf } from "."

const settings = { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" } as const
const seen = (given: Given) => ahead(snapshot(given))

/** The figure, what its lines come to, the sky and the lowest point of the line, side by side. */
function compared(given: Given) {
  const { safe, sky, days } = seen(given)
  const lines = safe.lines.reduce((sum, { amount }) => sum + amount, 0)
  const lowest = Math.min(...days.slice(0, safe.window.days).map(({ balance }) => balance))
  return { figure: safe.amount, lines, sky, lowest: lowest - safe.cushion, days: safe.window.days }
}

describe("the figure, its lines, the sky and the line of Home", () => {
  const before = (held: number, bill: number, change: Given = {}): Given => {
    const items = open(once("2026-12-28", { amount: bill }), salary())
    const mainIncome = mainIncomeOf(items, today)
    return { settings, accounts: [holds(bank, held)], items, mainIncome, ...change }
  }

  it.each<[string, Given, ReturnType<typeof compared>]>([
    [
      "enough",
      before(38_400_00, 20_967_00),
      { figure: 7_433_00, lines: 7_433_00, sky: 0, lowest: 7_433_00, days: 6 },
    ],
    [
      "exactly ₹0",
      before(30_000_00, 20_000_00),
      { figure: 0, lines: 0, sky: 1, lowest: 0, days: 6 },
    ],
    [
      "one rupee more than that",
      before(30_001_00, 20_000_00),
      { figure: 1_00, lines: 1_00, sky: 0.9998, lowest: 1_00, days: 6 },
    ],
    [
      "short",
      before(30_000_00, 21_000_00),
      { figure: 0, lines: 0, sky: 1, lowest: -1_000_00, days: 6 },
    ],
    [
      "below zero",
      before(5_000_00, 8_000_00),
      { figure: 0, lines: 0, sky: 1, lowest: -13_000_00, days: 6 },
    ],
    [
      "without a payday",
      { settings, accounts: [holds(bank, 14_000_00)] },
      { figure: 4_000_00, lines: 4_000_00, sky: 1 - 0.8, lowest: 4_000_00, days: 30 },
    ],
  ])("agree with %s", (_, given, expected) => {
    expect(compared(given)).toEqual(expected)
  })

  const none = { ...settings, cushion: 0 }
  it("agree without a cushion, where the bills of a month say how warm it is", () => {
    // ₹22,000 of rent a month, due on 5 January, and so after payday.
    const rent = open(item({ startsOn: "2027-01-05" }), salary())
    const mainIncome = mainIncomeOf(rent, today)
    const given = { settings: none, items: rent, mainIncome }
    expect(compared({ ...given, accounts: [holds(bank, 0)] })).toMatchObject({ figure: 0, sky: 1 })
    const some = compared({ ...given, accounts: [holds(bank, 550_00)] })
    expect(some).toMatchObject({ figure: 550_00, sky: 0.5 })
  })

  it("agree without a cushion or bills: clear with nothing missing, warm when something is", () => {
    const holding = (held: number) =>
      compared({ settings: none, accounts: [holds(bank, held)], items: [] })
    expect(holding(0)).toMatchObject({ figure: 0, sky: 0 })
    expect(holding(-1)).toMatchObject({ figure: 0, lines: 0, sky: 1 })
  })

  it("agree when only a card makes it short", () => {
    const accounts = [holds(bank, 12_000_00), holds(card, -3_000_00)]
    const found = compared({ settings, accounts })
    expect(found).toMatchObject({ figure: 0, lines: 0, sky: 1 })
  })
})

describe("whether there is a figure", () => {
  const known = (...accounts: Given["accounts"] & object) => isKnown(snapshot({ accounts }))

  it("needs an account that counts and is open", () => {
    expect(known(holds(bank, 0))).toBe(true)
    expect(known(holds(card, -3_000_00))).toBe(false)
    expect(known(holds({ ...bank, counts: false }, 5_000_00))).toBe(false)
    // Closed at zero while another one is not counted: ₹0 would be a guess.
    expect(known({ ...holds(bank, 0), closed: true })).toBe(false)
  })
})

describe("the days ahead", () => {
  it("are today and thirty more, each with its own sky", () => {
    const items = open(once("2026-12-28", { amount: 21_000_00 }), salary())
    const { days } = seen({ settings, items })
    expect(days).toHaveLength(31)
    expect([0, 3, 6].map((day) => [days[day]?.date, days[day]?.balance, days[day]?.sky])).toEqual([
      [today, 38_400_00, 0],
      ["2026-12-28", 17_400_00, 1],
      ["2026-12-31", 97_400_00, 0],
    ])
  })

  it("are warm below zero also without a cushion", () => {
    const { days } = seen({ settings: { ...settings, cushion: 0 }, accounts: [holds(bank, -1)] })
    expect(days[0]?.sky).toBe(1)
  })
})
