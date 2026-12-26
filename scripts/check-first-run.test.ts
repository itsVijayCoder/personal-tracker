import { expect, it } from "vitest"
import { problemsIn } from "./check-first-run.mjs"

const allowed = { "money/lists": 6, "money/save-entry": 18 }

it("has nothing to say about routes within their budget", () => {
  const rows = [
    { route: "money/lists", KB: 6 },
    { route: "money/save-entry", KB: 2 },
  ]
  expect(problemsIn(rows, allowed)).toEqual([])
})

it("names a route that runs too much for the first time, and one that nobody measured", () => {
  const problems = problemsIn([{ route: "money/lists", KB: 6.1 }], allowed)
  expect(problems).toHaveLength(2)
  expect(problems[0]).toMatch(/^money\/lists runs 6\.1 KB .* over 6\./)
  expect(problems[1]).toBe("money/save-entry was not measured.")
})
