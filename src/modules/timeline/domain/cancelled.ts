import type { DateKey } from "@/shared/date"
import type { Item, ItemDetails } from "./item"

/** Nothing is charged before a trial is over, also not on its last day if somebody cancels on it. */
export const isInTrial = ({ trialEnds }: Pick<Item, "trialEnds">, today: DateKey): boolean =>
  trialEnds !== null && trialEnds >= today

/**
 * A subscription ends in this app only, so it says where else to go. What is due already can still be
 * charged, so that stays.
 */
export const cancelledText = (
  { item, next }: { item: Pick<Item, "name" | "trialEnds">; next: { due: DateKey } },
  today: DateKey,
): string => {
  const isCharged = next.due <= today && !isInTrial(item, today)
  const ends = isCharged ? "ends after what is due" : "ended here"
  return `${item.name} ${ends}. Cancel it with the provider too`
}

/** The page on which its provider ends it, where somebody saved one. */
export const cancelPage = ({
  cancelUrl,
}: Pick<ItemDetails, "cancelUrl">): { link?: { label: string; href: string } } =>
  cancelUrl === null ? {} : { link: { label: "Open cancel page", href: cancelUrl } }
