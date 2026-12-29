import type { Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

/** A card that was put off. Its id is the key of the card. */
export interface StoredDecision extends Stored {
  quietUntil: DateKey
  /** What it said was missing then. Null for a card that says no such thing. */
  amount: Paise | null
}
