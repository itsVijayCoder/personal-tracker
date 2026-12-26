"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ApiError, call } from "@/client/api"
import { lockIfTold } from "@/client/changes"
import { finishEntry, useEntryScreen } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { type Asker, useChange } from "@/client/use-change"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import {
  type EntryInput,
  type EntrySaved,
  moneyContracts,
  type MoneyLists,
} from "@/modules/money/domain"
import { newId } from "@/shared/id"
import {
  afterNoAnswer,
  type Draft,
  draftOf,
  isWritten,
  reduceDraft,
  savedText,
  toEntry,
} from "../domain"

const { getState, setState } = useEntryScreen

/** It is on the screen again, to be looked at and saved once more. */
const notSent = { open: true, saving: false, next: null }

/** What a change did to closed accounts, which nobody asked for and so has to be told. */
const aboutAccounts = ({ reopened }: EntrySaved) =>
  reopened.map((name) => `. ${name} is open again`).join("")
const quiet = {
  // What it does to the figures is read again with the answer.
  update: () => undefined,
  message: aboutAccounts,
}

/**
 * Sends the entry on the screen, or deletes it. The screen waits for the answer, so that nothing
 * typed is lost when it is refused: closed in the meantime, it opens again with the reason.
 */
export function useSendEntry() {
  const write = useWriteAmount()
  const client = useQueryClient()
  const { mutate: saveEntry } = useChange(moneyContracts.saveEntry, quiet)
  const { mutate: removeEntry } = useChange(moneyContracts.removeEntry, quiet)

  /** What the screen does with an answer. `words` say what was done. */
  const asking = (
    draft: Draft,
    { sent, words, stayFor }: { sent: EntryInput; words: string; stayFor?: () => Draft },
  ): Asker => {
    const isStillHere = () => getState().draft?.id === draft.id
    setState({ draft, unanswered: sent })
    return {
      stored: (notice) => {
        const said = `${words}${notice.message}`
        const { open, next } = getState()
        if (stayFor !== undefined && isStillHere() && open && next === null) {
          setState({
            draft: stayFor(),
            saving: false,
            unanswered: null,
            said: { words: `${said}.`, wrong: false },
          })
          return
        }
        if (isStillHere()) finishEntry()
        useNotice.setState({ notice: { ...notice, message: said } })
      },
      refused: (why, { mayBeStored }) => {
        if (isStillHere())
          setState({
            ...notSent,
            unanswered: mayBeStored ? sent : null,
            said: { words: why, wrong: true },
          })
        else useNotice.setState({ notice: { kind: "refused", message: why, onRetry: null } })
      },
    }
  }

  /** Goes on with the entry as it is stored, when nobody knows what became of the last try. */
  const settle = (given: Draft, go: (draft: Draft, isGone: boolean) => void) => {
    const { unanswered } = getState()
    // One of its own for each try, so that a late answer can tell whether it is still about this one.
    const draft = { ...given }
    const isStillAsked = () => getState().saving && getState().draft === draft
    // Also something that was only looked at so far stays on the screen until the answer.
    setState({ draft, saving: true, said: null })
    if (unanswered?.id !== draft.id) {
      go(draft, false)
      return
    }
    call(moneyContracts.entry, { id: draft.id }).then(
      ({ entry }) => {
        // A lock can have come in between.
        if (!isStillAsked()) return
        if (entry === null && draft.paysOff !== null) {
          // What is owed can be something else by now, so the amount is looked at again first.
          const words = "The last try was not saved. Check the amount and save it again."
          setState({ ...notSent, unanswered: null, said: { words, wrong: true } })
          void client.invalidateQueries()
          return
        }
        go(afterNoAnswer(draft, unanswered, entry), entry === null)
      },
      (error: unknown) => {
        if (!isStillAsked() || lockIfTold(client, error)) return
        const words = error instanceof ApiError ? error.message : "Something went wrong."
        setState({ ...notSent, said: { words, wrong: true } })
      },
    )
  }

  return {
    save: (given: Draft, lists: MoneyLists, then: "close" | "next") => {
      settle(given, (draft) => {
        if (draft.editing !== null && !isWritten(draft)) {
          // It is stored just as it stands there.
          finishEntry()
          return
        }
        const sent = toEntry(draft)
        const words = savedText(draft, lists, write)
        const next = () => reduceDraft(draft, { do: "next", id: newId() }, lists)
        saveEntry(sent, asking(draft, { sent, words, ...(then === "next" && { stayFor: next }) }))
      })
    },
    remove: (given: Draft) => {
      settle(given, (draft, isGone) => {
        const { editing } = draft
        if (editing === null) return
        const deleted = "Entry deleted"
        if (isGone) {
          // The last try did it.
          finishEntry()
          useNotice.setState({ notice: { kind: "stored", message: deleted, onUndo: null } })
          void client.invalidateQueries()
          return
        }
        // What was typed since need not be complete, and is there again if this is refused.
        const { id, version } = editing
        const sent = toEntry(draftOf(editing))
        removeEntry({ id, version }, asking(draft, { sent, words: deleted }))
      })
    },
  }
}
