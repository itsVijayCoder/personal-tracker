import { expect, it } from "vitest"
import { pinProblem } from "."

it.each([
  ["111111", "repeat"],
  ["000000", "repeat"],
  ["123456", "run"],
  ["987654", "run"],
  ["012345", "run"],
  // As the keys lie on a keyboard, 0 comes after 9.
  ["567890", "run"],
  ["098765", "run"],
  ["12345", "length"],
  ["1234567", "length"],
  ["", "length"],
  ["12a456", "length"],
  ["１２３４５９", "length"],
  ["112233", null],
  ["123455", null],
  ["135790", null],
])("%s: %s", (pin, problem) => {
  expect(pinProblem(pin)).toBe(problem)
})
