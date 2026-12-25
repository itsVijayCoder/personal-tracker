import { describe, expect, it } from "vitest"
import { brokenRules } from "./lint"

const ownRules = (file: string, code: string) =>
  brokenRules(file, code, /^no-restricted-(syntax|imports)$/)

const domain = "src/modules/money/domain/x.ts"
const screen = "src/modules/money/ui/x.tsx"

/** [what it is about, file, refused, file, allowed] */
const cases: [string, string, string, string, string][] = [
  [
    "reading the time with Date.now",
    domain,
    "export const x = Date.now()",
    "src/platform/clock.ts",
    "export const x = Date.now()",
  ],
  [
    "reading the time with new Date",
    domain,
    "export const x = new Date()",
    domain,
    "export const x = new Date(0)",
  ],
  [
    "comparing with the name of a behaviour",
    domain,
    'export const isCard = (type: string) => type === "card"',
    "src/modules/money/domain/behaviours/x.ts",
    'export const isCard = (type: string) => type === "card"',
  ],
  [
    "a switch over the names of behaviours",
    domain,
    'export function x(type: string) { switch (type) { case "loan": return 1; default: return 0 } }',
    domain,
    'export function x(type: string) { switch (type) { case "income": return 1; default: return 0 } }',
  ],
  [
    "a hex colour",
    screen,
    'export const X = () => <p style={{ color: "#ff0000" }} />',
    screen,
    'export const X = () => <a href="#add">Add</a>',
  ],
  [
    "a colour function",
    screen,
    "export const X = () => <p style={{ color: `oklch(0.7 0.1 ${20})` }} />",
    screen,
    'export const X = () => <p style={{ color: "var(--money)" }} />',
  ],
  [
    "a colour in a class name",
    screen,
    'export const X = () => <p className="p-2 text-[#1a2b3c]" />',
    screen,
    'export const X = () => <p className="p-2 text-[length:var(--size)]" />',
  ],
  [
    "HTML from a string",
    screen,
    'export const X = () => <p dangerouslySetInnerHTML={{ __html: "" }} />',
    screen,
    "export const X = () => <p>{'<b>'}</p>",
  ],
  [
    "a default export",
    domain,
    "export default function x() {}",
    "src/app/x/page.tsx",
    "export default function Page() { return null }",
  ],
  [
    "memo by hand",
    screen,
    'import { useMemo } from "react"; export const x = useMemo',
    screen,
    'import { useState } from "react"; export const x = useState',
  ],
  [
    "all of Zod for one schema",
    domain,
    'import { z } from "zod"; export const x = z.string()',
    domain,
    'import * as z from "zod"; export const x = z.string()',
  ],
]

describe("own checks", () => {
  it.each(cases)("%s", async (_, refusedIn, refused, allowedIn, allowed) => {
    expect(await ownRules(refusedIn, refused)).toHaveLength(1)
    expect(await ownRules(allowedIn, allowed)).toEqual([])
  })

  it("keeps the other checks in the files that one of them leaves out", async () => {
    const compare = 'export const isCard = (type: string) => type === "card"'
    expect(await ownRules("src/platform/clock.ts", compare)).toHaveLength(1)
    expect(await ownRules("src/modules/money/domain/behaviours/x.ts", "Date.now()")).toHaveLength(1)
  })
})
