import type { StoredDecision } from "../domain"

export interface DecisionReader {
  /** What was said of cards before, also when they ask again by now. */
  find: (keys: readonly string[]) => Promise<readonly StoredDecision[]>
}
