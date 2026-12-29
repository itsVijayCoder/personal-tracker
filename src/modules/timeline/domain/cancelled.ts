import type { ItemDetails } from "./item"

/** A subscription ends in this app only, so it says where else to go. */
export const cancelledText = (name: string): string =>
  `${name} ended here. Cancel it with the provider too`

/** The page on which its provider ends it, where somebody saved one. */
export const cancelPage = ({
  cancelUrl,
}: Pick<ItemDetails, "cancelUrl">): { link?: { label: string; href: string } } =>
  cancelUrl === null ? {} : { link: { label: "Open cancel page", href: cancelUrl } }
