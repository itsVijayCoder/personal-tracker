"use client"

import { useState } from "react"
import { useAnswer, useKept } from "@/client/use-answer"
import { ButtonPair } from "@/components/patterns/button-pair"
import { ListRow } from "@/components/patterns/list-row"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SettingRow } from "@/components/patterns/setting-row"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { billOffersFor, billPaid, type SaidOfBills, withSaid } from "@/modules/entry/domain"
import { entryFrom, type MoneyLists } from "@/modules/money/domain"
import {
  AskingGoals,
  BeforeCheckRow,
  HeldWords,
  NotRead,
  saveWords,
  useHeld,
  useLists,
} from "@/modules/money/ui"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import {
  type AccountState,
  amountDue,
  cappedBy,
  everyText,
  isAskedOf,
  knownFrom,
  type MoneySnapshot,
  monthlyPrice,
  type Repeating,
  repeatingIn,
  type SettleInput,
  timelineContracts,
  usesIn,
} from "../domain"
import { ItemForm } from "./item-form"
import type { NewKind } from "./item-draft"
import { BillRows } from "./pays-rows"
import { useEndItem, useLogUse, useSettleItem } from "./use-item-changes"
import { dueWords, timesText, usedLately, waitsText } from "./words"

export type ItemAbout = Repeating | NewKind

const titles = { bill: "New bill", subscription: "New subscription", income: "New income" }

/** Adds a bill, a subscription or income, and changes one, ends it, or says what became of a date. */
export function ItemSheet({ sheet }: { sheet: Sheet<ItemAbout> }) {
  const { about, times, open, onOpenChange } = sheet
  const [listsNow, figures] = [useLists(), useAnswer(timelineContracts.moneySnapshot, {})] as const
  const [lists, snapshot] = [useKept(listsNow, open), useKept(figures, open)]
  if (about === undefined) {
    return (
      <ResponsiveSheet open={false} onOpenChange={onOpenChange} title="">
        {null}
      </ResponsiveSheet>
    )
  }
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={typeof about === "string" ? titles[about] : about.next.item.name}
    >
      {lists === undefined || snapshot === undefined ? (
        <NotRead answers={[listsNow, figures]} />
      ) : (
        <Content
          key={times}
          {...{ about, lists, snapshot, open }}
          onDone={() => {
            onOpenChange(false)
          }}
        />
      )}
      <AskingGoals isOpen={open} />
    </ResponsiveSheet>
  )
}

interface ContentProps {
  about: ItemAbout
  lists: MoneyLists
  snapshot: MoneySnapshot
  open: boolean
  onDone: () => void
}

function Content({ about, lists, snapshot, open, onDone }: ContentProps) {
  const form = { lists, snapshot, onDone, hasMainIncome: snapshot.mainIncome !== null }
  if (typeof about === "string") return <ItemForm about={about} {...form} />
  // As it is by now. Once it is over, as it was, while the sheet goes away.
  const seriesOf = ({ item }: Repeating) => item.seriesId
  const now = repeatingIn(snapshot).find((one) => seriesOf(one) === seriesOf(about)) ?? about
  return <Known one={now} open={open} {...form} />
}

type KnownProps = Omit<ContentProps, "about"> & {
  one: Repeating
  hasMainIncome: boolean
}

function Known({ one: now, open, ...form }: KnownProps) {
  const { snapshot, onDone } = form
  const { today } = snapshot
  const [isChanging, setChanging] = useState(now.item.label !== "subscription")
  // It can be asked then which goal the money came from, and what was said here is still right.
  const settle = useSettleItem(now, today)
  const held = useHeld<SettleInput>({ mutate: settle, open, onStored: onDone })
  // Without an answer the date may be settled by now, and the next one has another question.
  const [sent, setSent] = useState({ one: now, snapshot })
  const { one, snapshot: seen } = held.isHeld ? sent : { one: now, snapshot }
  const end = useEndItem(one, today)
  const endAndClose = () => {
    end()
    onDone()
  }
  return (
    <div className="grid gap-4">
      {one.next.due <= today && (
        <HasCome
          key={one.next.due}
          {...{ one, held }}
          snapshot={seen}
          onSkip={(input) => {
            settle(input)
            onDone()
          }}
          onPay={(input) => {
            setSent({ one, snapshot })
            held.send(input)
          }}
        />
      )}
      <div className="contents" inert={held.isHeld}>
        {!isChanging ? (
          <Subscription
            {...{ one, today, onDone }}
            lists={form.lists}
            onEnd={endAndClose}
            onChange={() => {
              setChanging(true)
            }}
          />
        ) : (
          one.changesOn !== null && (
            <ItemForm about={one} {...form}>
              {one.goesOn && (
                <Button variant="destructive" size="wide" onClick={endAndClose}>
                  {one.item.label === "subscription" ? "Cancel it" : "End it"}
                </Button>
              )}
            </ItemForm>
          )
        )}
      </div>
    </div>
  )
}

interface HasComeProps {
  one: Repeating
  snapshot: MoneySnapshot
  held: ReturnType<typeof useHeld<SettleInput>>
  onSkip: (input: SettleInput) => void
  onPay: (input: SettleInput) => void
}

/** A date that is here or past, and what became of it. */
function HasCome({ one, snapshot, held, onSkip, onPay }: HasComeProps) {
  const { today, accounts } = snapshot
  const write = useWriteAmount()
  const [id] = useState(newId)
  const [before, setBefore] = useState({ beforeCheck: false, toBeforeCheck: false })
  const [said, setSaid] = useState<SaidOfBills>({})
  const { item, due, waits } = one.next
  const about = { itemId: item.id, date: due }
  const day = due === today ? "today" : dateText(due, today)
  const { entryKind: kind, accountId, toAccountId, categoryId } = item
  // Of today, not of the day it was due: a check since then would not know of it.
  const whole = {
    ...{ id, version: 0, kind, accountId, toAccountId, categoryId },
    ...{ date: today, note: item.name, ...before },
    // What is owed now is what was left after a payment that the figure had already.
    amount: before.toBeforeCheck
      ? item.amount
      : (amountDue(snapshot, { itemId: item.id, due }) ?? 0),
  }
  // A loan takes no more than is owed on it, whoever pays it.
  const paid = cappedBy(snapshot, entryFrom(whole, null, knownFrom(snapshot)))
  const isCleared = paid.amount === 0
  const { amount } = paid
  const entry = { ...whole, amount }
  const typed = { entry: paid, before: [] }
  const bills = billOffersFor(said, typed, snapshot)
  const paysBill = billPaid(bills, typed, snapshot)
  const isDoubtful = bills.some(({ bill }) => bill.taken > 0)
  const isWaiting = bills.some(({ answer }) => answer === null)
  const isAsked = ({ account, check }: AccountState) =>
    [accountId, toAccountId].includes(account.id) && isAskedOf(check, entry, null, snapshot)
  return (
    <section aria-label="What is due">
      <p className="font-semibold">{waits ? `${waitsText(one)}, due ${day}` : `Due ${day}`}</p>
      <p className="mt-0.5 mb-2.5 text-sm text-muted-foreground">
        {!waits &&
          !isDoubtful &&
          !isCleared &&
          "Without an answer it counts as paid from the day after. "}
        {isCleared
          ? "Nothing is owed on this any more."
          : `${dueWords[kind].yes} means ${write(amount)} today. For another amount or day, add an entry.`}
      </p>
      <div inert={held.isHeld}>
        {accounts.filter(isAsked).map(({ account }) => {
          const side = account.id === accountId ? "beforeCheck" : "toBeforeCheck"
          return (
            <BeforeCheckRow
              key={account.id}
              name={account.name}
              value={before[side]}
              onChange={(is) => {
                setBefore((was) => ({ ...was, [side]: is }))
                held.forget()
              }}
            />
          )
        })}
        <BillRows
          {...{ bills, today }}
          typed={amount}
          onAnswer={(offer, is) => {
            setSaid((was) => withSaid(was, offer, is))
            held.forget()
          }}
        />
      </div>
      <HeldWords held={held} />
      <ButtonPair>
        <Button
          variant="secondary"
          disabled={held.isHeld}
          onClick={() => {
            onSkip({ ...about, result: "skipped" })
          }}
        >
          Skip this one
        </Button>
        <Button
          disabled={isWaiting || isCleared}
          onClick={() => {
            if (held.isHeld) held.sendAgain()
            else {
              const paid = { ...entry, ...(paysBill !== undefined && { paysBill }) }
              onPay({ ...about, result: "paid", entry: paid, asExpected: true })
            }
          }}
        >
          {isWaiting ? "Say what it pays" : saveWords(held, dueWords[kind].yes)}
        </Button>
      </ButtonPair>
    </section>
  )
}

/** "₹649 a month, ₹7,788 a year" */
function usePrice({ item }: Repeating): string {
  const write = useWriteAmount()
  const { amount, rule } = item
  const month = monthlyPrice(item)
  if (rule.repeats === "month" && rule.every === 1) {
    return `${write(amount)} a month, ${write(amount * 12)} a year`
  }
  if (rule.repeats === "once") return write(amount)
  return `${write(amount)} ${everyText(rule) ?? ""}, about ${write(month)} a month`
}

interface SubscriptionProps {
  one: Repeating
  today: DateKey
  lists: MoneyLists
  onDone: () => void
  onEnd: () => void
  onChange: () => void
}

/** Something about it that is only read. */
const Fact = ({ about, value }: { about: string; value: string | undefined }) => (
  <ListRow
    title={<span className="font-normal text-muted-foreground">{about}</span>}
    value={value}
  />
)

/** What a subscription costs and how much it is used, and whether to keep it. */
function Subscription({ one, today, lists, onDone, onEnd, onChange }: SubscriptionProps) {
  const { item, details, next, changesOn, goesOn } = one
  const use = useLogUse(one, today)
  const { count } = usesIn(details.uses, today)
  const payer = lists.accounts.find(({ id }) => id === item.accountId)
  const { trialEnds } = item
  const lately = usedLately(one, today, useWriteAmount())
  return (
    <>
      <div>
        <p className="text-sm text-muted-foreground">{usePrice(one)}</p>
        <div className="mt-1 divide-y divide-border">
          <Fact
            about={trialEnds !== null && trialEnds > today ? "Trial ends" : "Next charge"}
            value={next.due === today ? "Today" : dateText(next.due, today)}
          />
          <Fact about="Paid with" value={payer?.name} />
          {details.tracksUse && (
            <Fact about="Used this week" value={count === 0 ? "Not yet" : timesText(count)} />
          )}
          {lately !== null && (
            <Fact
              about="In the last 4 weeks"
              value={
                lately.times === 0
                  ? "Not used"
                  : [timesText(lately.times), lately.cost].filter(Boolean).join(", ")
              }
            />
          )}
          {changesOn !== null && (
            <SettingRow
              title="Change it"
              note="Price, day, account, use and the link to cancel it"
              onPress={onChange}
            />
          )}
        </div>
      </div>
      {details.tracksUse && (
        <Button variant="secondary" size="wide" onClick={use}>
          Used it today
        </Button>
      )}
      {goesOn && (
        <ButtonPair>
          <Button variant="secondary" onClick={onEnd}>
            Cancel it
          </Button>
          <Button onClick={onDone}>Keep it</Button>
        </ButtonPair>
      )}
    </>
  )
}
