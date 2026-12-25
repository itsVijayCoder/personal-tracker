import type { IconName } from "./icon"

/** Somewhere to go, with a page of its own. */
export interface Place {
  name: string
  href: string
  icon: IconName
}

/** Every place that is built, in the order of the navigation. */
export interface Places {
  /** Beside Add in the bar of a phone, two on each side. */
  bar: readonly [Place, Place, Place, Place]
  /** Behind More on a phone. The last one stands at the bottom of the side navigation. */
  more: readonly (Place & { note: string })[]
}

/** Also true for the pages inside a place, such as /money/income. */
export const isAt = ({ href }: Place, path: string | null) =>
  path === href || (href !== "/" && path?.startsWith(`${href}/`) === true)
