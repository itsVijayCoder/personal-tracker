import { expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { dayText, monthText, plainDayText, shortDayText, wholeDayText } from "./day"

it.each<[DateKey, string]>([
  ["2026-12-25", "Today"],
  ["2026-12-24", "Yesterday"],
  ["2026-12-19", "Sat, 19 Dec"],
  ["2026-12-26", "Sat, 26 Dec"],
  ["2025-12-19", "19 Dec 2025"],
  ["2027-01-12", "Tue, 12 Jan"],
  ["2027-11-25", "25 Nov 2027"],
])("calls %s %s", (date, text) => {
  expect(dayText(date, "2026-12-25")).toBe(text)
})

it.each<[DateKey, string]>([
  ["2026-12-25", "Today"],
  ["2026-12-24", "Yesterday"],
  ["2027-01-25", "25 Jan"],
  ["2027-11-25", "25 Nov 2027"],
])("leaves the weekday out where there is little room: %s", (date, text) => {
  expect(shortDayText(date, "2026-12-25")).toBe(text)
})

it("writes a day in full, short enough for a title or to be read out", () => {
  expect(wholeDayText("2026-12-31")).toBe("Thursday 31 Dec")
  expect(wholeDayText("2026-12-29", "long")).toBe("Tuesday 29 December")
})

it.each<[DateKey, string]>([
  ["2026-12-25", "25 Dec"],
  ["2026-12-24", "24 Dec"],
  ["2027-01-12", "12 Jan"],
  ["2025-12-19", "19 Dec 2025"],
])("names every day by its date alone: %s", (date, text) => {
  expect(plainDayText(date, "2026-12-25")).toBe(text)
})

it.each([
  ["2026-12", "December"],
  ["2026-02", "February"],
  ["2026-01", "January 2026"],
  ["2025-12", "December 2025"],
  ["2027-10", "October"],
  ["2027-12", "December 2027"],
])("names the month %s, with a year where another one could be meant", (name, text) => {
  expect(monthText(name, "2026-12-25")).toBe(text)
})
