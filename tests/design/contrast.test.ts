import { describe, expect, it } from "vitest"
import { token } from "../../scripts/tokens.mjs"
import { contrast, over, parseColour, type Colour } from "../helpers/contrast"

type Theme = "day" | "night"
/** What is drawn, and what it stands on: the names of tokens, from the ground up. */
interface Pair {
  drawn: string
  on: string[]
  sky?: string
  buttons?: string
}

const areas = ["money", "health", "ideas", "documents"]
const accounts = ["ink", "blue", "steel", "indigo", "teal", "violet", "plum", "clay"]
const skies = ["blue", "sea", "dawn", "slate"]
const ends = ["sky-top", "sky-bottom"]

const on = (drawn: string, ...on: string[]): Pair => ({ drawn, on })

/** Every text of the design system page, by day and by night. */
const texts: Pair[] = [
  ...["background", "card", "secondary"].flatMap((ground) => [
    on("foreground", ground),
    on("muted-foreground", ground),
  ]),
  on("destructive", "card"),
  on("destructive", "background"),
  ...["ink", "blue", "green", "violet"].map((buttons) => ({
    ...on("primary-foreground", "primary"),
    buttons,
  })),
  on("foreground", "background", "glass"),
  on("tab", "background", "glass"),
  on("foreground", "background", "glass", "tab-current"),
  on("toast-foreground", "toast"),
  ...areas.map((area) => on("on-solid", `solid-${area}`)),
  ...areas.map((area) => on("on-solid", `solid-${area}`, "solid-button")),
  on("solid-ink", "on-solid"),
  ...accounts.map((account) => on("on-account", `account-${account}`)),
  ...accounts.map((account) => on("on-solid", `wallet-${account}`, "wallet-sheen")),
  ...[1, 2, 3, 4, 5, 6].map((part) => on(`on-part-${part}`, `part-${part}`)),
  ...skies.flatMap((sky) =>
    ends.flatMap((end) => [
      { ...on("on-sky", end), sky },
      { ...on("on-sky", end, "key-on-sky"), sky },
    ]),
  ),
  on("on-sky", "sky-tight-top"),
  on("on-sky", "sky-tight-bottom"),
]

/** On the lock screen, which only the prototype has. */
const onTheLock: Pair[] = skies.flatMap((sky) =>
  ends.map((end) => ({ ...on("wrong-on-sky", end), sky })),
)

/** Every dot, line and part of a control that has to be seen. */
const marks: Pair[] = [
  ...areas.flatMap((area) => [on(area, "background"), on(area, "card")]),
  on("near", "background"),
  on("near", "card"),
  on("money", "track"),
  on("near", "track"),
  on("destructive", "track"),
  on("switch-off", "card"),
  on("solid-money", "card"),
  on("ring", "background"),
  on("ring", "card"),
  on("ring", "secondary"),
]

const themes: Theme[] = ["day", "night"]
const inBoth = (pairs: Pair[]) =>
  themes.flatMap((theme) =>
    pairs.map((pair) => ({
      ...pair,
      theme,
      look: [theme, pair.sky, pair.buttons].filter(Boolean).join(" "),
      ground: pair.on.join(" + "),
    })),
  )

function measured({ drawn, on, theme, sky, buttons }: Pair & { theme: Theme }): number {
  const look = { theme, ...(sky && { sky }), ...(buttons && { buttons }) }
  const ground = on
    .map((name) => parseColour(token(name, look)))
    .reduce((below: Colour, above) => over(above, below))
  return contrast(parseColour(token(drawn, look)), ground)
}

describe("contrast", () => {
  it.each(inBoth([...texts, ...onTheLock]))("$look: text $drawn on $ground", (pair) => {
    expect(measured(pair)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(inBoth(marks))("$look: mark $drawn on $ground", (pair) => {
    expect(measured(pair)).toBeGreaterThanOrEqual(3)
  })

  it("is measured for every pair of the design system page", () => {
    expect(inBoth([...texts, ...marks])).toHaveLength(166)
  })
})
