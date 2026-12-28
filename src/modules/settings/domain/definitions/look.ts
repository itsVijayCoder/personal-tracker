import * as z from "zod"
import { initialLook, type Look, looks } from "@/shared/look"
import { groupings, signs } from "@/shared/money"
import type { Definitions } from "./definition"

/** A choice from a list, with a word for each. */
function choice<K extends keyof Look, V extends Look[K] & string>(
  key: K,
  title: string,
  values: readonly V[],
  labels: Record<V, string>,
  kind: "choice" | "swatches" = "choice",
) {
  return {
    key,
    group: "look",
    title,
    schema: z.enum(values),
    initial: initialLook[key],
    control: {
      kind,
      options: values.map((value) => ({ value, label: labels[value] })),
    },
  } as const
}

/** How things are drawn. None of these is used in a rule. */
export const lookSettings: Pick<Definitions, keyof Look> = {
  theme: choice("theme", "Theme", looks.theme, { auto: "Auto", day: "Day", night: "Night" }),
  sky: choice(
    "sky",
    "Sky",
    looks.sky,
    { blue: "Blue", sea: "Sea", dawn: "Dawn", slate: "Slate" },
    "swatches",
  ),
  buttons: choice(
    "buttons",
    "Buttons",
    looks.buttons,
    {
      ink: "Ink",
      blue: "Blue",
      green: "Green",
      violet: "Violet",
    },
    "swatches",
  ),
  sign: choice("sign", "Currency sign", signs, {
    "₹": "₹",
    Rs: "Rs",
    $: "$",
    "€": "€",
    "": "None",
  }),
  grouping: choice("grouping", "Large numbers", groupings, {
    indian: "1,00,000",
    western: "100,000",
  }),
  motion: choice("motion", "Movement", looks.motion, { full: "Full", calm: "Calm" }),
  hidden: {
    key: "hidden",
    group: "look",
    title: "Hide amounts",
    note: "Shows dots in place of every figure",
    schema: z.boolean(),
    initial: initialLook.hidden,
    control: { kind: "switch" },
  },
}
