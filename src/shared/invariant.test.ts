import { expect, it } from "vitest"
import { invariant } from "./invariant"

it("is silent when the condition holds, and loud when it does not", () => {
  expect(() => {
    invariant(true, "never seen")
  }).not.toThrow()
  expect(() => {
    invariant(false, "a fraction of a paisa")
  }).toThrow("a fraction of a paisa")
})
