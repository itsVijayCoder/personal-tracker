"use client"

import { useState } from "react"
import { useKept } from "@/client/use-answer"
import { useChange } from "@/client/use-change"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { Input } from "@/components/ui/input"
import { newId } from "@/shared/id"
import { type Paise, readAmount } from "@/shared/money"
import {
  behaviourOf,
  changeOf,
  type ListedAccount,
  moneyContracts,
  type MoneyLists,
  type MoveToLoanInput,
  moveToLoanInput,
} from "../domain"
import { type AccountDraft, checkDraft, startDraft } from "./account-draft"
import { AccountFields } from "./account-fields"
import { AskingGoals } from "./asking-goals"
import { HeldWords, saveWords } from "./held-words"
import { WhileRead } from "./not-read"
import { useHeld } from "./use-held"
import { useLists } from "./use-lists"

interface MoveToLoanSheetProps {
  /** About the card, by its id. */
  sheet: Sheet<string>
}

/** "Move to a loan": what a card owes is owed on a loan from now on, one that is there or a new one. */
export function MoveToLoanSheet({ sheet }: MoveToLoanSheetProps) {
  const { about: cardId, times, open, onOpenChange } = sheet
  const answer = useLists()
  const lists = useKept(answer, open)
  const card = lists?.accounts.find(({ id }) => id === cardId)
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="Move to a loan">
      <WhileRead answers={[answer]}>
        {lists !== undefined && card !== undefined && (
          <MoveForm
            key={times}
            {...{ card, lists, open }}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        )}
      </WhileRead>
      <AskingGoals isOpen={open} />
    </ResponsiveSheet>
  )
}

/** What a choice of loan is called when there is none yet. No id looks like it. */
const isNew = "new"
const addsInterest = ({ behaviour }: { behaviour: ListedAccount["behaviour"] }) =>
  behaviourOf(behaviour).addsInterest
const owedOn = ({ balance }: Pick<ListedAccount, "balance">): Paise => Math.max(0, 0 - balance)

/** What the form says will be, and what the notice then says was. */
interface Move {
  amount: Paise
  loan: string
  /** Owed on each once it is stored. */
  card: Paise
  then: Paise
  /** What that means for safe to spend. */
  counts: string
}

/** What of a loan is part of safe to spend. */
function whatCounts(payer: ListedAccount | undefined, loan: string, isPaid: boolean): string {
  if (!isPaid)
    return `No monthly payment is planned for ${loan}, so safe to spend keeps none aside.`
  if (payer !== undefined && !(payer.counts && behaviourOf(payer.behaviour).mayCount))
    return `${payer.name} pays ${loan}, and is not counted in safe to spend.`
  return `Safe to spend counts the monthly payment of ${loan}, not all that it owes.`
}

interface MoveFormProps {
  card: ListedAccount
  lists: MoneyLists
  open: boolean
  onDone: () => void
}

function MoveForm({ card, lists, open, onDone }: MoveFormProps) {
  const write = useWriteAmount()
  const types = lists.types.filter(addsInterest)
  const loans = lists.accounts.filter((one) => !one.closed && addsInterest(one))
  const [id] = useState(newId)
  const [draft, setDraft] = useState<AccountDraft>(() => {
    const empty = startDraft(null, lists, types[0])
    // What it owes comes with the move. Whoever pays the card is likely to pay this as well.
    return { ...empty, opening: "0", paidFromId: card.card?.paidFromId ?? empty.paidFromId }
  })
  // An amount is undefined while it is all that is owed.
  const [typed, setTyped] = useState<string>()
  const [picked, setPicked] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [sent, setSent] = useState<Move | null>(null)
  const { mutate } = useChange(moneyContracts.moveToLoan, {
    // What it does to a bill is worked out by the server, and read again with its answer.
    update: () => undefined,
    message: (_, { amount: moved, loanId, newLoan: made }) => {
      const to = made?.name ?? loans.find((one) => one.id === loanId)?.name ?? "the loan"
      return `${write(moved)} moved from ${card.name} to ${to}`
    },
  })
  const held = useHeld<MoveToLoanInput>({ mutate, open, onStored: onDone })

  const owed = owedOn(card)
  const loan = loans.find((one) => one.id === picked)
  const choice = loan?.id ?? (types.length > 0 ? isNew : null)
  const { behaviour, problems, input: newLoan } = checkDraft(draft, null, lists)
  const amount = typed === undefined ? owed : (readAmount(typed) ?? Number.NaN)
  const amountProblem =
    moveToLoanInput.shape.amount.safeParse(amount).error?.issues[0]?.message ??
    (amount > owed ? "That is more than the card owes." : undefined)
  const change = (part: Partial<AccountDraft>) => {
    setDraft((now) => ({ ...now, ...part }))
    held.forget()
  }

  if (owed === 0 && !held.isHeld)
    return (
      <p role="status" className="py-3">
        {card.name} owes nothing any more.
      </p>
    )
  if (choice === null && !held.isHeld)
    return (
      <p role="status" className="py-3">
        Add a type for loans first, in Settings under Accounts and cards.
      </p>
    )

  const payerId = loan === undefined ? draft.paidFromId : loan.payment?.paidFromId
  const name = loan?.name ?? (draft.name.trim() === "" ? "the new loan" : draft.name.trim())
  const to = loan ?? { id: draft.id, balance: 0 }
  const owedThen = ({ id: of, balance }: Pick<ListedAccount, "id" | "balance">) =>
    owedOn({
      balance:
        balance + changeOf({ kind: "move", accountId: to.id, toAccountId: card.id, amount }, of),
    })
  const now: Move | null =
    amountProblem === undefined
      ? {
          ...{ amount, loan: name, card: owedThen(card), then: owedThen(to) },
          counts: whatCounts(
            lists.accounts.find((one) => one.id === payerId),
            name,
            loan === undefined || loan.payment?.stopped === false,
          ),
        }
      : null
  // Without an answer it may be stored by now, and what was sent is still what is asked about.
  const shown = held.isHeld ? sent : now
  // While it waits, the lists can have it already.
  const isSaid = tried && !held.isHeld
  const errorIn = (problem: string | undefined) =>
    isSaid && problem !== undefined ? { error: problem } : {}
  return (
    <SheetForm
      save={saveWords(held, "Move to a loan")}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setTried(true)
        held.forget()
        if (now === null || (loan === undefined && newLoan === null)) return
        setSent(now)
        held.send({
          ...{ id, cardId: card.id, amount, loanId: loan?.id ?? draft.id },
          newLoan: loan === undefined ? newLoan : null,
        })
      }}
    >
      <FormField label="Amount to move" {...errorIn(amountProblem)}>
        <AmountInput
          typed={typed}
          stored={held.isHeld && sent !== null ? sent.amount : owed}
          onType={(text) => {
            setTyped(text)
            held.forget()
          }}
        />
      </FormField>
      {loans.length > 0 && (
        <FormField label="To">
          <ChoicePills
            label="To"
            value={choice}
            onChange={(chosen) => {
              setPicked(chosen)
              held.forget()
            }}
            options={[
              ...(types.length > 0 ? [{ value: isNew, label: "New loan" }] : []),
              ...loans.map((one) => ({ value: one.id, label: one.name })),
            ]}
          />
        </FormField>
      )}
      {choice === isNew && (
        <>
          {(types.length > 1 || problems.typeId !== undefined) && (
            <FormField label="Type" {...errorIn(problems.typeId)}>
              <ChoicePills
                label="Type"
                value={behaviour === null ? null : draft.typeId}
                onChange={(typeId) => {
                  const type = types.find((one) => one.id === typeId)
                  if (type !== undefined) change({ typeId, worksAs: type.behaviour })
                }}
                options={types.map((one) => ({
                  ...{ value: one.id, label: one.name, icon: one.icon },
                }))}
              />
            </FormField>
          )}
          <FormField label="Name" {...errorIn(problems.name)}>
            <Input
              autoComplete="off"
              placeholder="Card balance"
              value={draft.name}
              onValueChange={(text) => {
                change({ name: text })
              }}
            />
          </FormField>
          {behaviour !== null && (
            <AccountFields
              behaviour={behaviour}
              account={null}
              draft={draft}
              problems={isSaid ? problems : {}}
              accounts={lists.accounts}
              onChange={change}
            />
          )}
        </>
      )}
      <div className="grid gap-2 text-sm">
        {shown !== null && (
          <p>
            {card.name} owes {write(shown.card)} then, and {shown.loan} {write(shown.then)}.{" "}
            {shown.counts}
          </p>
        )}
        <p className="text-muted-foreground">No money moves. It is no income and no spending.</p>
      </div>
      <HeldWords held={held} />
    </SheetForm>
  )
}
