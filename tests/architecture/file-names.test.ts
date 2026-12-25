import { execFileSync } from "node:child_process"
import { expect, it } from "vitest"

const kebabCase = /^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+)+$/

it("names every file in kebab-case", () => {
  const folders = ["src", "worker", "tests", "lint", "scripts"]
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", ...folders], {
    encoding: "utf8",
  }).split("\n")
  const names = files.filter(Boolean).map((file) => file.slice(file.lastIndexOf("/") + 1))
  expect(names.length).toBeGreaterThan(0)
  expect(names.filter((name) => !kebabCase.test(name))).toEqual([])
})
