"use client"

import { openEntryWith } from "@/client/stores/entry"
import type { Cached } from "@/client/changes"
import { type Asker, useSend } from "@/client/use-change"
import { DecisionStack } from "@/components/patterns/decision-stack"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { draftToPay, draftToSettle } from "@/modules/entry/domain"
import { type Home, timelineContracts } from "@/modules/timeline/domain"
import { addDays } from "@/shared/date"
import { newId } from "@/shared/id"
import { type Act, type Choice, findCards, type Opening } from "../domain"
import { StatementSheet } from "./later"
import type { AboutStatement } from "./statement-sheet"

const shownAs = (choice: Choice) => ({ label: choice.label, asks: "opens" in choice })

/** What needs an answer. They are found in the figures that Home shows, so both always agree. */
export function Decisions({ home }: { home: Home }) {
  const write = useWriteAmount()
  const send = useSend()
  const statement = useSheet<AboutStatement>()
  const { today, accounts } = home.snapshot
  const cards = findCards(home, write)

  /** The card goes at once. What the answer did to the figures is read again when it is stored. */
  const store = (key: string, { contract, input, said }: Act, asker?: Asker) => {
    const shown = {
      update: (cached: Cached) => {
        cached.update(timelineContracts.home, {}, (before) => ({
          ...before,
          putOff: [...before.putOff, { key, until: addDays(today, 1) }],
        }))
      },
      message: () => said,
    }
    send(contract, input, shown, asker)
  }
  const open = (key: string, opening: Opening) => {
    if (opening.sheet === "settle") {
      const { item, due, date, amount } = opening
      openEntryWith(draftToSettle(item, { id: newId(), due, date, amount }))
    } else if (opening.sheet === "pay-bill") {
      openEntryWith(draftToPay(opening, { id: newId(), today }))
    } else {
      const name = accounts.find(({ account }) => account.id === opening.cardId)?.account.name
      statement.show({ ...opening, key, name: name ?? "Card" })
    }
  }

  return (
    <>
      <DecisionStack
        title="Decisions"
        questions={cards.map(({ key, area, title, text, yes, no }) => ({
          ...{ key, area, title, text, yes: shownAs(yes), no: shownAs(no) },
        }))}
        onAnswer={(key, side) => {
          const choice = cards.find((card) => card.key === key)?.[side]
          if (choice === undefined) return
          if ("does" in choice) store(key, choice.does)
          else open(key, choice.opens)
        }}
      />
      {statement.about && (
        <StatementSheet
          key={statement.times}
          sheet={statement}
          about={statement.about}
          today={today}
          onSave={store}
        />
      )}
    </>
  )
}
