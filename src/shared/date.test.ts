import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  addDays,
  addMonths,
  type DateKey,
  dateKey,
  dayOf,
  daysBetween,
  everyDays,
  everyMonths,
  minutesInto,
  startOf,
  numberOf,
  timeZone,
  todayIn,
} from "./date"

const india = "Asia/Kolkata"
const anyDate = fc
  .date({ min: new Date("1900-01-01"), max: new Date("2200-12-31"), noInvalidDate: true })
  .map((date) => dateKey.parse(date.toISOString().slice(0, 10)))

describe("dateKey", () => {
  it("takes a real day", () => {
    expect(dateKey.parse("2028-02-29")).toBe("2028-02-29")
  })

  it.each(["2027-02-30", "2027-02-29", "2027-13-01", "2027-1-1", "2027-01-01T00:00", "", 20270101])(
    "refuses %s",
    (value) => {
      expect(dateKey.safeParse(value).success).toBe(false)
    },
  )
})

describe("timeZone", () => {
  it.each(["Asia/Kolkata", "Asia/Calcutta", "Europe/Berlin", "UTC"])("takes %s", (zone) => {
    expect(timeZone.parse(zone)).toBe(zone)
  })

  it.each(["", "Asia/Nowhere", "India", "x".repeat(65), 5.5])("refuses %o", (zone) => {
    expect(timeZone.safeParse(zone).success).toBe(false)
  })
})

describe("addDays", () => {
  it("crosses the end of a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31")
  })

  it("moves by exactly as many days as daysBetween counts", async () => {
    await fc.assert(
      fc.property(anyDate, fc.integer({ min: -100_000, max: 100_000 }), (date, days) => {
        expect(daysBetween(date, addDays(date, days))).toBe(days)
      }),
    )
  })

  it("refuses a part of a day", () => {
    expect(() => addDays("2027-01-01", 0.5)).toThrow()
  })
})

describe("addMonths", () => {
  it.each<[DateKey, number, number | undefined, DateKey]>([
    ["2027-01-31", 1, undefined, "2027-02-28"],
    ["2027-02-28", 1, 31, "2027-03-31"],
    ["2028-01-31", 1, undefined, "2028-02-29"],
    ["2026-12-15", 1, undefined, "2027-01-15"],
    ["2027-01-15", -1, undefined, "2026-12-15"],
    ["2027-03-31", -13, undefined, "2026-02-28"],
    ["2027-01-10", 0, 31, "2027-01-31"],
  ])("%s and %i months, day %s, is %s", (date, months, day, expected) => {
    expect(addMonths(date, months, day)).toBe(expected)
  })
})

describe("the months of the calendar", () => {
  it("are as long as Date says, in any year", async () => {
    await fc.assert(
      fc.property(anyDate, fc.integer({ min: -900, max: 900 }), (date, months) => {
        const lastDay = new Date(`${date}T00:00:00Z`)
        lastDay.setUTCMonth(lastDay.getUTCMonth() + months + 1, 0)
        expect(addMonths(date, months, 31)).toBe(lastDay.toISOString().slice(0, 10))
      }),
      { numRuns: 1000 },
    )
  })
})

function take(days: Iterable<number>, count: number): readonly number[] {
  const taken: number[] = []
  for (const day of days) {
    taken.push(day)
    if (taken.length === count) break
  }
  return taken
}

describe("a day as a number", () => {
  it("reads like the day, and leads back to it", async () => {
    expect(numberOf("2026-12-05")).toBe(20261205)
    expect(dayOf(20261205)).toBe("2026-12-05")
    expect(dayOf(numberOf("0001-02-28"))).toBe("0001-02-28")
    await fc.assert(fc.property(anyDate, (date) => dayOf(numberOf(date)) === date))
  })

  it("comes before another when its day does", async () => {
    await fc.assert(fc.property(anyDate, anyDate, (a, b) => numberOf(a) < numberOf(b) === a < b))
  })
})

describe("everyDays", () => {
  it("begins with the first day", () => {
    const days = take(everyDays("2026-12-25", 14), 6).map(dayOf)
    expect([days[0], days[1], days[5]]).toEqual(["2026-12-25", "2027-01-08", "2027-03-05"])
  })

  it("finds the same days as addDays", async () => {
    await fc.assert(
      fc.property(anyDate, fc.integer({ min: 1, max: 800 }), (first, days) => {
        const expected = Array.from({ length: 60 }, (_, times) => addDays(first, times * days))
        expect(take(everyDays(first, days), 60).map(dayOf)).toEqual(expected)
      }),
      { numRuns: 1000 },
    )
  })

  it.each([0, -7, 0.5])("refuses a step of %s days", (days) => {
    expect(() => take(everyDays("2027-01-01", days), 1)).toThrow()
  })
})

describe("everyMonths", () => {
  it("comes back to a day that a short month lacks", () => {
    expect(take(everyMonths("2027-01-31", 1, 31), 4).map(dayOf)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ])
  })

  it("finds the same days as addMonths", async () => {
    const [step, day] = [fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 31 })]
    await fc.assert(
      fc.property(anyDate, step, day, (first, months, day) => {
        const expected = Array.from({ length: 60 }, (_, times) => {
          return addMonths(first, times * months, day)
        })
        expect(take(everyMonths(first, months, day), 60).map(dayOf)).toEqual(expected)
      }),
      { numRuns: 1000 },
    )
  })

  it.each([
    [0, 1],
    [0.5, 1],
    [1, 0],
    [1, 32],
    [1, 1.5],
  ])("refuses a step of %s months to day %s", (months, day) => {
    expect(() => take(everyMonths("2027-01-01", months, day), 1)).toThrow()
  })
})

describe("a year without four digits", () => {
  it("is no day", () => {
    expect(() => addDays("9999-12-31", 1)).toThrow()
    expect(() => addMonths("9999-12-31", 1)).toThrow()
    expect(() => addMonths("0000-01-01", -1)).toThrow()
    expect(() => dayOf(100000101)).toThrow()
    expect(addMonths("0001-01-31", 1)).toBe("0001-02-28")
  })
})

describe("daysBetween", () => {
  it("counts from one year into the next", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1)
    expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1)
  })
})

describe("todayIn", () => {
  const midnight = Date.UTC(2026, 11, 25, 18, 30)

  it("starts the day at midnight in India", () => {
    expect(todayIn(midnight, india)).toBe("2026-12-26")
    expect(todayIn(midnight - 1, india)).toBe("2026-12-25")
  })

  it("is already today at 5 in the morning, when it is still yesterday in UTC", () => {
    expect(todayIn(Date.UTC(2026, 11, 25, 23, 30), india)).toBe("2026-12-26")
  })
})

describe("startOf", () => {
  it("is midnight on the wall", () => {
    expect(startOf("2026-12-26", india)).toBe(Date.UTC(2026, 11, 25, 18, 30))
    expect(startOf("2026-12-26", "UTC")).toBe(Date.UTC(2026, 11, 26))
    expect(startOf("2026-12-26", "Pacific/Auckland")).toBe(Date.UTC(2026, 11, 25, 11))
    expect(startOf("2026-12-26", "America/New_York")).toBe(Date.UTC(2026, 11, 26, 5))
  })

  it.each([
    // The clocks of Cairo go from 0:00 to 1:00 on this day, and from 24:00 back to 23:00 on that one.
    ["Africa/Cairo", "2026-04-24"],
    ["Africa/Cairo", "2026-10-30"],
    // Those of Havana go from 1:00 back to 0:00, so there is a second midnight.
    ["America/Havana", "2026-11-01"],
    ["America/New_York", "2026-03-08"],
    ["America/New_York", "2026-11-01"],
  ] as const)("is the first moment in %s on %s", (zone, day) => {
    const start = startOf(day, zone)
    expect(todayIn(start, zone)).toBe(day)
    expect(todayIn(start - 1, zone)).toBe(addDays(day, -1))
  })
})

describe("minutesInto", () => {
  it("counts from midnight in India", () => {
    expect(minutesInto(Date.UTC(2026, 11, 25, 18, 30), india)).toBe(0)
    expect(minutesInto(Date.UTC(2026, 11, 25, 18, 29), india)).toBe(23 * 60 + 59)
    expect(minutesInto(Date.UTC(2026, 11, 25, 3, 30), india)).toBe(9 * 60)
  })
})
