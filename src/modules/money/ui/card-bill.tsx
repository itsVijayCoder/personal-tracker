"use client"

import type { Answer } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { Meter } from "@/components/patterns/meter"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { usePreferences } from "@/components/preferences/preferences"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { plainDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import type { Home, MoneySnapshot } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import {
  type CardBill as Bill,
  cardBills,
  type ListedAccount,
  type MoneyLists,
  nextBill,
  openBill,
} from "../domain"
import { Fact } from "./fact"
import { MoveToLoanSheet } from "./later"

const factsOf = (cardId: string, snapshot: MoneySnapshot | null) =>
  snapshot?.cards.find(({ accountId }) => accountId === cardId)

/** The bill of a card that is out and not paid in full. Null while nobody knows. */
export function openBillOf(
  cardId: string,
  snapshot: MoneySnapshot | null,
): Bill | undefined | null {
  const facts = factsOf(cardId, snapshot)
  return facts && snapshot ? openBill(cardBills(facts, snapshot.today)) : null
}

/** That bill, and the one that still grows. Null while nobody knows. */
function billsOf({ id, card, balance }: ListedAccount, snapshot: MoneySnapshot | null) {
  const facts = factsOf(id, snapshot)
  if (card === null || snapshot === null || facts === undefined) return null
  const open = openBillOf(id, snapshot) ?? undefined
  const amounts = { owed: Math.max(0, 0 - balance), left: open?.left ?? 0 }
  return { open, next: nextBill({ card }, facts, amounts, snapshot.today) }
}

/** How an amount is written, and whether it is hidden. Then nothing says which way it goes either. */
export interface Telling {
  write: (amount: Paise) => string
  hidden: boolean
}

/** What a card says below its amount. Null while nothing is known of its bills. */
export function cardNote(
  account: ListedAccount,
  snapshot: MoneySnapshot | null,
  { write, hidden }: Telling,
): string | null {
  const bills = billsOf(account, snapshot)
  if (bills === null || snapshot === null) return null
  const { open, next } = bills
  const day = (date: typeof next.dueDate) => plainDayText(date, snapshot.today)
  if (open !== undefined) return `${write(open.left)} to pay by ${day(open.dueDate)}`
  if (account.balance > 0 && !hidden) return `In credit, closes ${day(next.statementDate)}`
  return `Closes ${day(next.statementDate)}, leaves your bank ${day(next.dueDate)}`
}

interface CardBillProps {
  account: ListedAccount
  home: Answer<Home>
  lists: MoneyLists
}

export const CardBill = (props: CardBillProps) => (
  <Section title="This card bill">
    <Box>
      <LimitUsed account={props.account} />
      <Bills {...props} />
      <ToLoan card={props.account} />
    </Box>
  </Section>
)

/** For a balance that is paid back month by month from now on. */
function ToLoan({ card }: { card: ListedAccount }) {
  const sheet = useSheet<string>()
  return (
    <>
      {card.balance < 0 && (
        <div className="py-3">
          <Button
            variant="secondary"
            size="wide"
            onClick={() => {
              sheet.show(card.id)
            }}
          >
            Move to a loan
          </Button>
        </div>
      )}
      <MoveToLoanSheet sheet={sheet} />
    </>
  )
}

/** How much of the limit is used, for a card that has one. */
function LimitUsed({ account: { limit, balance } }: { account: ListedAccount }) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  if (limit === null) return null
  const used = Math.max(0, 0 - balance)
  return (
    <div className="grid gap-2 pt-3.5 pb-2.5">
      <Meter label="Of the limit" value={used} max={limit} tone={used > limit ? "over" : "plain"} />
      <p className="text-sm text-muted-foreground">
        {limit > 0 && !hidden && `${Math.floor((used * 100) / limit)}% of your `}
        {write(limit)} limit
      </p>
    </div>
  )
}

function Bills({ account, home, lists }: CardBillProps) {
  if (home.is === "loading") return <RowShapes />
  if (home.is === "failed") return <TryAgain why={home.why} onRetry={home.retry} />
  const { snapshot } = home.data
  const bills = billsOf(account, snapshot)
  if (bills === null)
    return <p className="py-3 text-muted-foreground">Its bills are not known yet.</p>
  const { open, next } = bills
  const leaves = (paidFromId: string | undefined) =>
    `Leaves ${lists.accounts.find(({ id }) => id === paidFromId)?.name ?? "your bank"}`
  const day = (date: typeof next.dueDate) => plainDayText(date, snapshot.today)
  return (
    <>
      {open !== undefined && (
        <>
          <Fact name={`Bill of ${day(open.statementDate)}`}>
            <Amount value={open.left} />
          </Fact>
          <Fact name={leaves(open.paidFromId)}>{day(open.dueDate)}</Fact>
        </>
      )}
      <Fact name={open === undefined ? "This bill closes" : "The next one closes"}>
        {day(next.statementDate)}
      </Fact>
      <Fact name="Bill so far">
        <Amount value={next.amount} />
      </Fact>
      <Fact name={leaves(account.card?.paidFromId)}>{day(next.dueDate)}</Fact>
    </>
  )
}
