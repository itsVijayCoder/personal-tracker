"use client"

import { closeEntry, useEntryScreen } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { useChange } from "@/client/use-change"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { moneyContracts, type MoneyLists } from "@/modules/money/domain"
import { newId } from "@/shared/id"
import { type Draft, reduceDraft, savedText, toEntry } from "../domain"

/**
 * Sends the entry on the screen. The screen waits for the answer, so that nothing typed is lost when
 * it is refused: closed in the meantime, it opens again with the reason.
 */
export function useSaveEntry() {
  const write = useWriteAmount()
  const { mutate } = useChange(moneyContracts.saveEntry, {
    // What it does to the figures is read again with the answer.
    update: () => undefined,
    message: () => "",
  })
  return (draft: Draft, lists: MoneyLists, then: "close" | "next") => {
    const words = savedText(draft, lists, write)
    const isStillHere = () => useEntryScreen.getState().draft?.id === draft.id
    // Also something that was only looked at so far stays on the screen until the answer.
    useEntryScreen.setState({ draft, saving: true, said: null })
    mutate(toEntry(draft), {
      stored: (notice) => {
        if (then === "next" && isStillHere() && useEntryScreen.getState().open) {
          const next = reduceDraft(draft, { do: "next", id: newId() }, lists)
          useEntryScreen.setState({
            draft: next,
            saving: false,
            said: { words: `${words}.`, wrong: false },
          })
          return
        }
        if (isStillHere()) closeEntry()
        useNotice.setState({ notice: { ...notice, message: words } })
      },
      refused: (why) => {
        if (isStillHere())
          useEntryScreen.setState({ open: true, saving: false, said: { words: why, wrong: true } })
        else useNotice.setState({ notice: { kind: "refused", message: why, onRetry: null } })
      },
    })
  }
}
