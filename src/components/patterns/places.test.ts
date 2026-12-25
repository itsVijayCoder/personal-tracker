import { expect, it } from "vitest"
import { isAt } from "./places"

const place = (href: string) => ({ name: "A place", href, icon: "home" as const })

it.each([
  ["/money", "/money", true],
  ["/money", "/money/income", true],
  ["/money", "/moneybox", false],
  ["/money", "/", false],
  ["/", "/", true],
  ["/", "/money", false],
  ["/", null, false],
])("%s is the place of %s: %s", (href, path, expected) => {
  expect(isAt(place(href), path)).toBe(expected)
})
