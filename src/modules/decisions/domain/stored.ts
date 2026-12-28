import type { Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"

/** A card that was put off. Its id is the key of the card. */
export interface StoredDecision extends Stored {
  quietUntil: DateKey
}
