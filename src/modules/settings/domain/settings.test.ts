import { describe, expect, it } from "vitest"
import { looks } from "@/shared/look"
import { definitions, readSettings, settingKeys, settingsContracts, store } from "."
import { settingsRow } from "../../../../tests/fixtures/settings"

const row = (look: Record<string, unknown> = {}) => settingsRow({ look })
const initial = {
  theme: "auto",
  sky: "blue",
  buttons: "ink",
  sign: "₹",
  grouping: "indian",
  motion: "full",
  hidden: false,
  lockAfter: 1,
  fingerprintFirst: true,
  cover: true,
}

describe("every definition", () => {
  it.each(settingKeys)("of %s starts with a value that it allows, and knows its own key", (key) => {
    const { schema, initial: start, key: own, control } = definitions[key]
    expect(schema.safeParse(start)).toEqual({ success: true, data: start })
    expect(own).toBe(key)
    if (control.kind === "switch") expect(typeof start).toBe("boolean")
    else expect(control.options.map(({ value }) => value)).toContain(start)
  })

  it("offers exactly what its schema allows", () => {
    const { control } = definitions.sky
    const values = control.kind === "swatches" ? control.options.map(({ value }) => value) : []
    expect(values).toEqual(looks.sky)
  })
})

describe("reading", () => {
  it("gives the start of the spec when nothing was chosen", () => {
    expect(readSettings(row())).toEqual(initial)
  })

  it("loses only the choice that is broken, and ignores a setting that is gone", () => {
    const stored = row({ theme: "pink", sky: "dawn", hidden: "yes", sign: null, sparkles: true })
    expect(readSettings(stored)).toEqual({ ...initial, sky: "dawn" })
  })
})

describe("storing", () => {
  it("puts a choice about the look beside the others, also those it does not know", () => {
    const before = row({ theme: "night", sparkles: true })
    expect(store(before, { key: "sky", group: "look" }, "sea")).toEqual(
      row({ theme: "night", sparkles: true, sky: "sea" }),
    )
    expect(before).toEqual(row({ theme: "night", sparkles: true }))
  })

  it("puts one that is only about the arrangement into the layout", () => {
    expect(store(row(), { key: "cards", group: "home" }, false)).toEqual({
      ...row(),
      layout: { cards: false },
    })
  })

  it("puts one that a rule uses into its column", () => {
    expect(store(row(), { key: "lockAfter", group: "privacy" }, 5)).toEqual({
      ...row(),
      lockAfter: 5,
    })
  })
})

describe("what the save route takes", () => {
  const { input } = settingsContracts.save
  it.each([
    { key: "theme", value: "night" },
    { key: "sign", value: "" },
    { key: "hidden", value: true },
    { key: "lockAfter", value: 0 },
  ])("%o", (given) => {
    expect(input.safeParse(given)).toEqual({ success: true, data: given })
  })

  it.each([
    { key: "theme", value: "pink" },
    { key: "theme", value: "sea" },
    { key: "hidden", value: "true" },
    { key: "hidden" },
    { key: "lockAfter", value: 60 },
    { key: "lockAfter", value: "1" },
    { key: "sparkles", value: true },
    { key: "toString", value: "x" },
    { key: "timeZone", value: "Asia/Kolkata" },
    { key: "theme", value: "night", version: 1 },
    "theme",
    null,
  ])("not %o", (given) => {
    expect(input.safeParse(given).success).toBe(false)
  })
})
