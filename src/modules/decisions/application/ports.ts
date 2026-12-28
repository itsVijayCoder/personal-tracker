import type { StoredDecision } from "../domain"

export interface DecisionReader {
  /** What was said of a card before, also when it asks again by now. */
  find: (key: string) => Promise<StoredDecision | null>
}
