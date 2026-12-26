"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ApiError, call } from "@/client/api"
import { lockIfTold } from "@/client/changes"
import { closeEntry, useEntryScreen } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { useChange } from "@/client/use-change"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { moneyContracts, type MoneyLists } from "@/modules/money/domain"
import { newId } from "@/shared/id"
import { afterNoAnswer, type Draft, reduceDraft, savedText, toEntry } from "../domain"

/**
 * Sends the entry on the screen. The screen waits for the answer, so that nothing typed is lost when
 * it is refused: closed in the meantime, it opens again with the reason.
 */
export function useSaveEntry() {
  const write = useWriteAmount()
  const client = useQueryClient()
  const { mutate } = useChange(moneyContracts.saveEntry, {
    // What it does to the figures is read again with the answer.
    update: () => undefined,
    message: () => "",
  })

  const send = (draft: Draft, lists: MoneyLists, then: "close" | "next") => {
    const words = savedText(draft, lists, write)
    const sent = toEntry(draft)
    const isStillHere = () => useEntryScreen.getState().draft?.id === draft.id
    useEntryScreen.setState({ draft, unanswered: sent })
    mutate(sent, {
      stored: (notice) => {
        if (then === "next" && isStillHere() && useEntryScreen.getState().open) {
          const next = reduceDraft(draft, { do: "next", id: newId() }, lists)
          useEntryScreen.setState({
            draft: next,
            saving: false,
            unanswered: null,
            said: { words: `${words}.`, wrong: false },
          })
          return
        }
        if (isStillHere()) closeEntry()
        useNotice.setState({ notice: { ...notice, message: words } })
      },
      refused: (why, { mayBeStored }) => {
        if (isStillHere())
          useEntryScreen.setState({
            open: true,
            saving: false,
            unanswered: mayBeStored ? sent : null,
            said: { words: why, wrong: true },
          })
        else useNotice.setState({ notice: { kind: "refused", message: why, onRetry: null } })
      },
    })
  }

  return (draft: Draft, lists: MoneyLists, then: "close" | "next") => {
    const { unanswered } = useEntryScreen.getState()
    // Also something that was only looked at so far stays on the screen until the answer.
    useEntryScreen.setState({ draft, saving: true, said: null })
    if (unanswered?.id !== draft.id) {
      send(draft, lists, then)
      return
    }
    // The last try may be stored. What it became decides whether this one adds or changes.
    call(moneyContracts.entry, { id: draft.id }).then(
      ({ entry }) => {
        // A lock can have come in between.
        if (useEntryScreen.getState().saving)
          send(afterNoAnswer(draft, unanswered, entry), lists, then)
      },
      (error: unknown) => {
        if (lockIfTold(client, error)) return
        const words = error instanceof ApiError ? error.message : "Something went wrong."
        useEntryScreen.setState({ open: true, saving: false, said: { words, wrong: true } })
      },
    )
  }
}
