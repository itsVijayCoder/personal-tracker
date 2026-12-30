"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ApiError, call } from "@/client/api"
import { type Cached, lockIfTold } from "@/client/changes"
import { finishEntry, useEntryScreen } from "@/client/stores/entry"
import { useNotice, wordsOf } from "@/client/stores/notice"
import { type Asker, useChange } from "@/client/use-change"
import { usePreferences } from "@/components/preferences/preferences"
import { dateText } from "@/components/text/day"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import {
  type BillAnswer,
  type EntrySaved,
  isStoredAs,
  moneyContracts,
  type MoneyLists,
} from "@/modules/money/domain"
import { type Home, type MoneySnapshot, timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import {
  afterNoAnswer,
  answeredWords,
  askedOf,
  deletedText,
  type Draft,
  draftOf,
  entryIn,
  entrySent,
  homeAfter,
  type HomeChange,
  isPlanned,
  isWritten,
  reduceDraft,
  savedText,
  type Sending,
  sendingOf,
  toEntry,
} from "../domain"

const { getState, setState } = useEntryScreen

/** The figures that the screen showed, and what somebody said of a bill that it pays no more. */
interface About {
  snapshot: MoneySnapshot
  bill?: BillAnswer
}

const idOf = (sent: Sending) => (sent.as === "plan" ? sent.input : entrySent(sent)).id

/** Only an entry that is there already pays something no more, so nothing planned has an answer. */
function withBill(sent: Sending, bill: BillAnswer | undefined): Sending {
  if (bill === undefined || sent.as === "plan") return sent
  const entry = { ...entrySent(sent), bill }
  if (sent.as === "entry") return { as: "entry", input: entry }
  return sent.as === "settle"
    ? { as: "settle", input: { ...sent.input, entry } }
    : { as: "pay-bill", input: { ...sent.input, entry } }
}

const lastWasSaved = "The last try was saved. You will find it under All entries."

/** It is on the screen again, to be looked at and saved once more. */
const notSent = { open: true, saving: false, next: null }

/** What a change did to closed accounts, which nobody asked for and so has to be told. */
const aboutAccounts = ({ reopened }: EntrySaved) =>
  reopened.map((name) => `. ${name} is open again`).join("")
const quiet = {
  // `onHome` shows it. Everything else is read again with the answer.
  update: () => undefined,
  message: aboutAccounts,
}

/**
 * Moves the figures of Home at once. What is said of a bill that is paid no more, and what only
 * comes later, waits for the answer of the server.
 */
const onHome =
  (lists: MoneyLists, bill: BillAnswer | undefined, changeOf: (home: Home) => HomeChange | null) =>
  (cached: Cached) => {
    if (bill !== undefined) return
    cached.update(timelineContracts.home, {}, (home) => {
      const change = changeOf(home)
      return change === null ? home : homeAfter(home, change, lists)
    })
  }

/**
 * Sends the entry on the screen, or deletes it. The screen waits for the answer, so that nothing
 * typed is lost when it is refused: closed in the meantime, it opens again with the reason.
 */
export function useSendEntry() {
  const write = useWriteAmount()
  const client = useQueryClient()
  const { mutate: saveEntry } = useChange(moneyContracts.saveEntry, quiet)
  const { mutate: saveItem } = useChange(timelineContracts.saveItem, quiet)
  const { mutate: settleItem } = useChange(timelineContracts.settle, quiet)
  const { mutate: payBill } = useChange(moneyContracts.payBill, quiet)
  const { mutate: removeEntry } = useChange(moneyContracts.removeEntry, quiet)

  /** What the screen does with an answer. `words` say what was done, in the way of that moment. */
  const asking = (
    draft: Draft,
    {
      sent,
      words,
      update,
      stayFor,
    }: Pick<Asker, "update"> & { sent: Sending; words: () => string; stayFor?: () => Draft },
  ): Asker => {
    const isStillHere = () => getState().draft?.id === draft.id
    setState({ draft, unanswered: sent })
    return {
      ...(update && { update }),
      stored: (notice) => {
        const said = `${words()}${notice.message}`
        const { open, next } = getState()
        if (stayFor !== undefined && isStillHere() && open && next === null) {
          const { hidden } = usePreferences.getState()
          setState({
            draft: stayFor(),
            saving: false,
            unanswered: null,
            said: {
              words: `${wordsOf({ ...notice, message: said }, { hidden })}.`,
              ...{ wrong: false, hidden },
            },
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

  /** Puts the entry back on the screen, with the reason why nothing came of it. */
  const giveBack = (words: string, change: { unanswered?: null } = {}) => {
    setState({ ...notSent, ...change, said: { words, wrong: true } })
  }

  /** Goes on with the entry as it is stored, when nobody knows what became of the last try. */
  const settle = (
    given: Draft,
    go: (draft: Draft, isGone: boolean) => void,
    isAgain: (sent: Sending, draft: Draft) => boolean,
  ) => {
    const { unanswered } = getState()
    // One of its own for each try, so that a late answer can tell whether it is still about this one.
    const draft = { ...given }
    const isStillAsked = () => getState().saving && getState().draft === draft
    // Also something that was only looked at so far stays on the screen until the answer.
    setState({ draft, saving: true, said: null })
    if (unanswered === null || idOf(unanswered) !== draft.id) {
      go(draft, false)
      return
    }
    const failed = (error: unknown) => {
      if (!isStillAsked() || lockIfTold(client, error)) return
      giveBack(error instanceof ApiError ? error.message : "Something went wrong.")
    }
    // What is owed can be something else by now, so the amount is looked at again first.
    const lookAgain = () => {
      giveBack("The last try was not saved. Check the amount and save it again.", {
        unanswered: null,
      })
      void client.invalidateQueries()
    }
    if (unanswered.as === "plan") {
      call(timelineContracts.moneySnapshot, {}).then(({ items }) => {
        if (!isStillAsked()) return
        const isThere = items.some(({ item }) => item.id === draft.id)
        // The same once more is stored once. Anything else would stand beside what is there.
        if (!isThere && draft.paysOff !== null) lookAgain()
        else if (!isThere || isAgain(unanswered, draft)) go(draft, false)
        else giveBack("The last try was saved. Change it under Bills and subscriptions.")
      }, failed)
      return
    }
    const input = entrySent(unanswered)
    call(moneyContracts.entry, { id: draft.id }).then(({ entry }) => {
      // A lock can have come in between.
      if (!isStillAsked()) return
      if (entry === null && draft.paysOff !== null) lookAgain()
      else go(afterNoAnswer(draft, input, entry), entry === null)
    }, failed)
  }

  return {
    save: (
      given: Draft,
      { lists, snapshot, then, bill }: About & { lists: MoneyLists; then: "close" | "next" },
    ) => {
      const { today } = snapshot
      const day = (date: DateKey) => dateText(date, today)
      settle(
        given,
        (draft, isGone) => {
          if (draft.editing !== null && !isWritten(draft)) {
            // It is stored just as it stands there.
            finishEntry()
            return
          }
          if (draft.editing !== null && isPlanned(draft, today)) {
            // The last try stored it without anything to come.
            giveBack(lastWasSaved)
            return
          }
          const { answered } = askedOf(draft, snapshot)
          const { unanswered: last } = getState()
          // The last try did it. The same once more brings its answer, and stores nothing. What
          // repeats since is new.
          const isStored = last?.as === "settle" && !isGone && draft.editing === null
          const isAsBefore = isStored && !isPlanned(draft, today)
          if (isStored && !isStoredAs(entrySent(last), toEntry(draft))) {
            // It was changed elsewhere as well, so neither the last try nor this one is right.
            giveBack(lastWasSaved)
            return
          }
          if (answered !== null && !isStored) {
            // Another device was first, or has changed it since.
            giveBack(answered === "stored" ? lastWasSaved : answeredWords[answered], {
              unanswered: null,
            })
            void client.invalidateQueries()
            return
          }
          const sent = isAsBefore ? last : withBill(sendingOf(draft, lists, snapshot), bill)
          const words = () => savedText(draft, lists, { amount: write, day, snapshot })
          const next = () => reduceDraft(draft, { do: "next", id: newId(), today }, lists)
          const update = onHome(lists, bill, (home) => {
            const after = sent.as === "plan" ? null : entryIn(draft, home.snapshot)
            const { answered, match, paysBill } = askedOf(draft, home.snapshot)
            // Home has it already, or the server will refuse it.
            if (after === null || answered !== null || isAsBefore) return null
            return { before: draft.editing, after, match, paysBill }
          })
          const asker = asking(draft, {
            ...{ sent, words, update },
            ...(then === "next" && { stayFor: next }),
          })
          if (sent.as === "plan") saveItem(sent.input, asker)
          else if (sent.as === "settle") settleItem(sent.input, asker)
          else if (sent.as === "pay-bill") payBill(sent.input, asker)
          else saveEntry(sent.input, asker)
        },
        (sent, draft) => JSON.stringify(sent) === JSON.stringify(sendingOf(draft, lists, snapshot)),
      )
    },
    remove: (given: Draft, { lists, snapshot, bill }: About & { lists: MoneyLists }) => {
      settle(
        given,
        (draft, isGone) => {
          const { editing } = draft
          if (editing === null) return
          const day = (date: DateKey) => dateText(date, snapshot.today)
          const deleted = deletedText(snapshot, editing, { day })
          if (isGone) {
            // The last try did it.
            finishEntry()
            useNotice.setState({ notice: { kind: "stored", message: deleted, onUndo: null } })
            void client.invalidateQueries()
            return
          }
          // What was typed since need not be complete, and is there again if this is refused.
          const { id, version } = editing
          const sent = { as: "entry", input: toEntry(draftOf(editing)) } as const
          removeEntry(
            { id, version, ...(bill && { bill }) },
            asking(draft, {
              ...{ sent, words: () => deleted },
              update: onHome(lists, bill, () => ({
                ...{ before: editing, after: null, match: null, paysBill: undefined },
              })),
            }),
          )
        },
        () => false,
      )
    },
  }
}
