"use client"

import { useState } from "react"
import { useAnswer, useKept } from "@/client/use-answer"
import { useChange } from "@/client/use-change"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import {
  moneyContracts,
  type MoneyLists,
  type SettlePersonInput,
  shownCategories,
} from "@/modules/money/domain"
import { HeldWords, NotRead, saveWords, useHeld, useLists } from "@/modules/money/ui"
import { newId } from "@/shared/id"
import { type MoneySnapshot, payingBack, timelineContracts } from "../domain"
import { CategoryChoice } from "./category-choice"

/** "Call it even": what is open with a person will not be paid back, so it is an expense or income. */
export function EvenSheet({ sheet }: { sheet: Sheet<string> }) {
  const { about: personId, times, open, onOpenChange } = sheet
  const [listsNow, figures] = [useLists(), useAnswer(timelineContracts.moneySnapshot, {})] as const
  const [lists, snapshot] = [useKept(listsNow, open), useKept(figures, open)]
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="Call it even">
      {lists === undefined || snapshot === undefined ? (
        <NotRead answers={[listsNow, figures]} />
      ) : (
        personId !== undefined && (
          <EvenForm
            key={times}
            {...{ personId, lists, snapshot, open }}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        )
      )}
    </ResponsiveSheet>
  )
}

/** What is open with a person now, and what would turn it round once it is even. */
function factsOf(snapshot: MoneySnapshot, personId: string) {
  const state = snapshot.accounts.find(({ account }) => account.id === personId)
  const balance = state?.balance ?? 0
  const planned = balance === 0 ? [] : payingBack(snapshot, { id: personId, balance })
  return { name: state?.account.name ?? "", balance, planned, today: snapshot.today }
}

interface EvenFormProps {
  personId: string
  lists: MoneyLists
  snapshot: MoneySnapshot
  open: boolean
  onDone: () => void
}

function EvenForm({ personId, lists, snapshot, open, onDone }: EvenFormProps) {
  const write = useWriteAmount()
  const [id] = useState(newId)
  const [picked, setPicked] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const now = factsOf(snapshot, personId)
  const { mutate } = useChange(moneyContracts.settlePerson, {
    // What it does is worked out by the server, and read again with its answer.
    update: () => undefined,
    message: () => `Nothing is open with ${now.name} any more`,
  })
  const held = useHeld<SettlePersonInput>({ mutate, open, onStored: onDone })
  // Without an answer it may be even by now, and what was sent is still what is asked about.
  const [sent, setSent] = useState(now)
  const { name, balance, planned, today } = held.isHeld ? sent : now
  const kind = balance > 0 ? "out" : "in"
  const usual = shownCategories(lists.categories).find(
    ({ starter }) => starter === (kind === "out" ? "other" : "other-income"),
  )
  const isRight = lists.categories.some((one) => one.id === picked && one.kind === kind)
  const categoryId = (isRight ? picked : usual?.id) ?? null
  if (balance === 0)
    return (
      <p role="status" className="py-3">
        Nothing is open with {name} any more.
      </p>
    )
  return (
    <SheetForm
      save={saveWords(held, "Call it even")}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setTried(true)
        held.forget()
        if (categoryId === null) return
        setSent(now)
        held.send({
          ...{ id, personId, balance, categoryId },
          ends: planned.map(({ item, due }) => ({ itemId: item.id, due, amount: item.amount })),
        })
      }}
    >
      <div className="grid gap-2">
        <p>
          {balance > 0
            ? `${name} will not pay back ${write(balance)}, so it becomes an expense of yours.`
            : `You will not pay back ${write(-balance)} to ${name}, so it becomes income of yours.`}{" "}
          No money moves now.
        </p>
        {planned.map(({ item, due }) => (
          <p key={item.id} className="text-sm text-muted-foreground">
            Ends the {write(item.amount)} planned for {dateText(due, today)}.
          </p>
        ))}
      </div>
      <CategoryChoice
        {...{ kind }}
        categories={lists.categories}
        value={categoryId}
        onChange={(chosen) => {
          setPicked(chosen)
          held.forget()
        }}
        {...(tried && categoryId === null && { error: "Pick a category." })}
      />
      <HeldWords held={held} />
    </SheetForm>
  )
}
