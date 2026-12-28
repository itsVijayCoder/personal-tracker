import { describe, expect, it } from "vitest"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import { moneyMonth, monthNamed } from "."

/** The due dates of a salary on one day of the month, from November 2026 on. */
const paydaysOn = (day: number, months = 30): DateKey[] =>
  Array.from({ length: months }, (_, index) => addMonths("2026-11-01", index, day))

/** Each month that some day of these years falls in, once, in order. */
function monthsOver(starts: Parameters<typeof moneyMonth>[1], from: DateKey, days: number) {
  const found = new Map<string, { start: DateKey; end: DateKey; days: number }>()
  for (let index = 0; index < days; index++) {
    const date = addDays(from, index)
    const { name, start, end } = moneyMonth(date, starts)
    expect(start <= date && date <= end).toBe(true)
    const known = found.get(name) ?? { start, end, days: 0 }
    expect([known.start, known.end]).toEqual([start, end])
    found.set(name, { ...known, days: known.days + 1 })
  }
  return found
}

describe("a money month", () => {
  it.each([1, 10, 15, 16, 17, 28])("from the %i is named by its first day alone", (day) => {
    for (const { start, name } of Array.from({ length: 24 }, (_, months) =>
      moneyMonth(addMonths("2026-01-20", months), day),
    ))
      expect(monthNamed(start)).toBe(name)
  })

  it("from the 1st is the calendar month", () => {
    expect(moneyMonth("2026-12-25", 1)).toEqual({
      name: "2026-12",
      start: "2026-12-01",
      end: "2026-12-31",
    })
    expect(moneyMonth("2027-02-01", 1)).toMatchObject({ start: "2027-02-01", end: "2027-02-28" })
  })

  it("from the 10th runs to the 9th of the next month", () => {
    const december = { name: "2026-12", start: "2026-12-10", end: "2027-01-09" }
    expect(moneyMonth("2026-12-10", 10)).toEqual(december)
    expect(moneyMonth("2027-01-09", 10)).toEqual(december)
    expect(moneyMonth("2026-12-09", 10).name).toBe("2026-11")
    expect(moneyMonth("2027-01-10", 10).name).toBe("2027-01")
  })

  it("from payday, 30 November to 30 December, is December", () => {
    const december = { name: "2026-12", start: "2026-11-30", end: "2026-12-30" }
    const paydays: DateKey[] = ["2026-11-30", "2026-12-31", "2027-01-31"]
    expect(moneyMonth("2026-11-30", paydays)).toEqual(december)
    expect(moneyMonth("2026-12-30", paydays)).toEqual(december)
    expect(moneyMonth("2026-12-31", paydays).name).toBe("2027-01")
  })

  it("that starts on the 16th or the 17th is named after the 16th inside it", () => {
    expect(moneyMonth("2026-12-25", 16)).toMatchObject({ name: "2026-12", start: "2026-12-16" })
    expect(moneyMonth("2026-12-25", 17)).toMatchObject({ name: "2027-01", start: "2026-12-17" })
  })

  it.each(Array.from({ length: 31 }, (_, index) => index + 1))(
    "with a payday on the %i has each calendar month's name once",
    (day) => {
      const names = [...monthsOver(paydaysOn(day), "2027-01-01", 730).keys()]
      const first = Date.UTC(2027, 0, 1)
      // From the month that holds 1 January 2027 to the one that holds 30 December 2028.
      const wanted = names.map((_, index) => {
        const start = new Date(first)
        start.setUTCMonth((names[0] === "2026-12" ? -1 : 0) + index)
        return start.toISOString().slice(0, 7)
      })
      expect(names).toEqual(wanted)
      expect(names.length).toBeGreaterThanOrEqual(24)
    },
  )

  it("is the same from a payday as from that day of the month", () => {
    for (let day = 1; day <= 28; day++) {
      expect(monthsOver(paydaysOn(day), "2027-01-01", 400)).toEqual(
        monthsOver(day, "2027-01-01", 400),
      )
    }
  })

  it("without a payday in its month starts on the day of the last one before", () => {
    const stopped: DateKey[] = ["2026-10-05", "2026-11-16"]
    expect(moneyMonth("2026-12-20", stopped).start).toBe("2026-12-16")
    expect(moneyMonth("2027-01-20", stopped).start).toBe("2027-01-16")
  })

  it("starts on the 16th in the month in which payday moves there", () => {
    expect(moneyMonth("2026-12-20", ["2026-11-10", "2026-12-16"]).start).toBe("2026-12-16")
  })

  it("before the first known payday uses that same day of the month", () => {
    const paydays = paydaysOn(25)
    expect(moneyMonth("2026-08-30", paydays)).toEqual({
      name: "2026-09",
      start: "2026-08-25",
      end: "2026-09-24",
    })
  })

  it("without a monthly income starts on the 1st", () => {
    expect(moneyMonth("2026-12-25", [])).toMatchObject({ start: "2026-12-01", end: "2026-12-31" })
  })

  it("keeps the past as it was when the salary moves to another day", () => {
    // On the 10th until December, then on the 25th from January.
    const later: DateKey[] = ["2026-11-10", "2026-12-10", "2027-01-25", "2027-02-25"]
    const months = monthsOver(later, "2026-11-10", 120)
    expect([...months].map(([name, { start }]) => [name, start])).toEqual([
      ["2026-11", "2026-11-10"],
      ["2026-12", "2026-12-10"],
      // No salary was due for January, so it begins on the day of the one before.
      ["2027-01", "2027-01-10"],
      ["2027-02", "2027-01-25"],
      ["2027-03", "2027-02-25"],
    ])

    // On the 25th until December, then on the 10th: two were due for January, and the first counts.
    const earlier: DateKey[] = ["2026-11-25", "2026-12-25", "2027-01-10", "2027-02-10"]
    expect(moneyMonth("2027-01-12", earlier)).toEqual({
      name: "2027-01",
      start: "2026-12-25",
      end: "2027-02-09",
    })
  })
})
