import type { DecisionReader } from "../../src/modules/decisions/application"
import type { StoredDecision } from "../../src/modules/decisions/domain"
import type { memoryStore } from "./store"

export const memoryDecisionReader = (
  store: Pick<ReturnType<typeof memoryStore<{ decisions: StoredDecision }>>, "rows">,
): DecisionReader => ({
  find: (keys) => Promise.resolve(store.rows("decisions").filter(({ id }) => keys.includes(id))),
})
