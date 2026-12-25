import { expect, it } from "vitest"
import { id, newId } from "./id"

it("makes ids that its own check accepts, a new one each time", () => {
  const first = newId()
  expect(id.parse(first)).toBe(first)
  expect(newId()).not.toBe(first)
})

it("refuses anything that is not a UUID", () => {
  for (const value of ["", "1", "main-bank", "0b8e1c1e-5d9c-4a57-9f0b"]) {
    expect(id.safeParse(value).success).toBe(false)
  }
})
