"use client"

import { useSearchParams } from "next/navigation"
import { useAnswerOfToday } from "@/client/use-answer"
import { Box } from "@/components/patterns/box"
import { Icon } from "@/components/patterns/icon"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { WalletStack } from "@/components/patterns/wallet-stack"
import { Button } from "@/components/ui/button"
import { timelineContracts } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { behaviourOf, type ListedAccount, mayBeUsual, type MoneyLists } from "../domain"
import { AccountActions } from "./account-actions"
import { Balance } from "./balance"
import { CardBill, cardNote } from "./card-bill"
import { LatestHere } from "./latest-here"
import { AccountSheet } from "./later"
import { OverTime } from "./over-time"

/** The accounts to spend from as a stack, one in front with all about it, then everything else. */
export function AccountsBelow({ lists }: { lists: MoneyLists }) {
  const open = lists.accounts.filter(({ closed }) => !closed)
  const stack = open.filter(mayBeUsual)
  const wanted = useSearchParams().get("show")
  const front = stack.find(({ id }) => id === wanted) ?? stack[0]
  const sheet = useSheet<ListedAccount | null>()
  return (
    <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
      <div className="min-w-0">
        {front !== undefined && <InFront {...{ front, stack, lists }} onEdit={sheet.show} />}
      </div>
      <div className="min-w-0">
        <SavingsAndLoans
          lists={lists}
          accounts={open.filter((account) => !mayBeUsual(account))}
          onAdd={() => {
            sheet.show(null)
          }}
        />
        <OverTime lists={lists} />
      </div>
      <AccountSheet sheet={sheet} />
    </div>
  )
}

const iconOf = ({ types }: MoneyLists, { typeId }: ListedAccount) =>
  types.find(({ id }) => id === typeId)?.icon ?? "other"

/** Back and a reload keep it. It is an id, and says nothing. */
function bringForward(id: string) {
  window.history.replaceState(null, "", `${window.location.pathname}?show=${id}`)
}

interface InFrontProps {
  front: ListedAccount
  stack: readonly ListedAccount[]
  lists: MoneyLists
  onEdit: (account: ListedAccount) => void
}

function InFront({ front, stack, lists, onEdit }: InFrontProps) {
  const write = useWriteAmount()
  const home = useAnswerOfToday(timelineContracts.home, {})
  const snapshot = home.is === "there" ? home.data.snapshot : null
  const noteOf = (account: ListedAccount) =>
    account.card !== null
      ? cardNote(account, snapshot, write)
      : account.counts
        ? "Counted in safe to spend"
        : "Not counted in safe to spend"
  return (
    <>
      <WalletStack
        label="Accounts you spend from"
        value={front.id}
        onChange={bringForward}
        cards={stack.map((account) => {
          const { id, name, colour, balance, typeId, behaviour } = account
          const type = lists.types.find((one) => one.id === typeId)?.name
          return {
            ...{ id, name, colour, icon: iconOf(lists, account) },
            ...(type !== undefined && type !== name && { type }),
            balance: <Balance account={account} />,
            // What is owed has no minus. Below zero an account to spend from does.
            amount: behaviourOf(behaviour).owes ? Math.abs(balance) : balance,
            note: noteOf(account),
          }
        })}
      />
      <div className="mt-3.5">
        <AccountActions account={front} snapshot={snapshot} onEdit={onEdit} />
      </div>
      {front.card !== null && <CardBill account={front} home={home} lists={lists} />}
      <LatestHere key={front.id} account={front} lists={lists} />
    </>
  )
}

interface SavingsAndLoansProps {
  lists: MoneyLists
  accounts: readonly ListedAccount[]
  onAdd: () => void
}

function SavingsAndLoans({ lists, accounts, onAdd }: SavingsAndLoansProps) {
  const write = useWriteAmount()
  return (
    <Section
      title="Savings and loans"
      action={
        <Button variant="secondary" size="sm" onClick={onAdd}>
          <Icon name="plus" />
          Add account
        </Button>
      }
    >
      <Box>
        {accounts.length === 0 && (
          <p className="py-3 text-muted-foreground">Savings, investments and loans stand here.</p>
        )}
        {accounts.map((account) => (
          <ListRow
            key={account.id}
            lead={<RowMark name={iconOf(lists, account)} colour={account.colour} />}
            title={account.name}
            note={noteOf(account, write)}
            value={<Balance account={account} />}
            href={`/money/entries?show=${account.id}`}
          />
        ))}
      </Box>
    </Section>
  )
}

function noteOf(
  { behaviour, payment, loan }: ListedAccount,
  write: (amount: Paise) => string,
): string {
  if (!behaviourOf(behaviour).owes) return "Never counted as safe to spend"
  const rate = loan?.rateBps == null ? "" : ` at ${loan.rateBps / 100}%`
  return payment === null ? "No monthly payment" : `${write(payment.amount)} a month${rate}`
}
