import { expect, it } from "vitest"
import type { AnyRows, Change } from "@/shared/commit"
import { turnRound, undoProblem } from "."

const row = (id: string, version = 1) => ({ id, version, updatedAt: 1 })
const now = 10 * 86_400_000
const about = {
  ...{ id: "c", version: 1, updatedAt: now, label: "Lunch" },
  list: [],
  undone: false,
}
const record = { ...about, revision: 7 }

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

it("can be undone for a day, once, and while nothing else was stored", () => {
  const at = { now, revision: 7 }
  expect(undoProblem(record, at)).toBeNull()
  expect(undoProblem({ ...record, updatedAt: now - 86_399_999 }, at)).toBeNull()
  expect(undoProblem({ ...record, updatedAt: now - 86_400_000 }, at)).toBe("late")
  expect(undoProblem({ ...record, undone: true }, { now, revision: 8 })).toBe("done")
  expect(undoProblem(record, { now, revision: 8 })).toBe("changed")
  expect(undoProblem({ ...record, revision: null }, at)).toBe("late")
  expect(undoProblem(null, at)).toBe("late")
})
