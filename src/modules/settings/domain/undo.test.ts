import { expect, it } from "vitest"
import type { AnyRows, Change } from "@/shared/commit"
import { turnRound, undoProblem } from "."

const row = (id: string, version = 1) => ({ id, version, updatedAt: 1 })
const now = 10 * 86_400_000
const record = { id: "c", version: 1, updatedAt: now, label: "Lunch", list: [], undone: false }

it("turns each change round, the last one first", () => {
  const list: Change<AnyRows>[] = [
    { op: "insert", table: "accounts", row: row("a") },
    { op: "update", table: "accounts", before: row("b", 1), after: row("b", 2) },
    { op: "delete", table: "entries", before: row("e", 3) },
  ]
  expect(turnRound(list)).toEqual([
    { op: "insert", table: "entries", row: row("e", 3) },
    { op: "update", table: "accounts", before: row("b", 2), after: row("b", 1) },
    { op: "delete", table: "accounts", before: row("a") },
  ])
})

it("can be undone for a day, once", () => {
  expect(undoProblem(record, now)).toBeNull()
  expect(undoProblem({ ...record, updatedAt: now - 86_399_999 }, now)).toBeNull()
  expect(undoProblem({ ...record, updatedAt: now - 86_400_000 }, now)).toBe("late")
  expect(undoProblem({ ...record, undone: true }, now)).toBe("done")
  expect(undoProblem(null, now)).toBe("late")
})
