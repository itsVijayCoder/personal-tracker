import { globSync } from "node:fs"
import { expect, it } from "vitest"
import { entries } from "../../src/app/gallery/entries"

const folder = "src/components/patterns/"
const names = globSync(`${folder}*.tsx`)
  .map((file) => file.slice(folder.length, -".tsx".length))
  .filter((name) => !name.includes("."))

it("shows every pattern", () => {
  expect(names.length).toBeGreaterThan(0)
  expect(entries.map(({ name }) => name).sort()).toEqual(names.sort())
})

it("shows at least one state of each", () => {
  expect(entries.filter(({ states }) => Object.keys(states).length === 0)).toEqual([])
})
