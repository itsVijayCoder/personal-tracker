import { create } from "zustand"

/**
 * What is searched for among the entries. It is personal, so it is in memory only and never in the
 * address of the page.
 */
export const useEntrySearch = create<{ typed: string }>()(() => ({ typed: "" }))

export const clearSearch = (): void => {
  useEntrySearch.setState({ typed: "" })
}
