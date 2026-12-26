import { expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { dayText } from "./day"

it.each<[DateKey, string]>([
  ["2026-12-25", "Today"],
  ["2026-12-24", "Yesterday"],
  ["2026-12-19", "Sat, 19 Dec"],
  ["2026-12-26", "Sat, 26 Dec"],
  ["2025-12-19", "19 Dec 2025"],
])("calls %s %s", (date, text) => {
  expect(dayText(date, "2026-12-25")).toBe(text)
})
