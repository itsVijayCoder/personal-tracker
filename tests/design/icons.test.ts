import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { drawing, pictures } from "../../scripts/icons.mjs"

it("draws the icon with the colours of the tokens", () => {
  expect(readFileSync("src/app/icon.svg", "utf8")).toBe(drawing)
})

it.each(pictures)("keeps $file $size wide and high", ({ file, size }) => {
  const picture = readFileSync(file)
  // A PNG says its width and height right after the name of its first part.
  expect(picture.toString("latin1", 12, 16)).toBe("IHDR")
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([size, size])
})
