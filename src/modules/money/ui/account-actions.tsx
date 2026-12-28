"use client"

import { now, zoneHere } from "@/client/clock"
import { openEntryWith } from "@/client/stores/entry"
import { ButtonPair } from "@/components/patterns/button-pair"
import { Icon } from "@/components/patterns/icon"
import { useSheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import {
  type Draft,
  draftFrom,
  draftToPay,
  draftToPayLoan,
  usualBank,
} from "@/modules/entry/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { todayIn } from "@/shared/date"
import { newId } from "@/shared/id"
import { behaviourOf, type ListedAccount, type MoneyLists } from "../domain"
import { typeOf } from "./account-type"
import { openBillOf } from "./card-bill"
import { CheckSheet } from "./later"

interface AccountActionsProps {
  account: ListedAccount
  lists: MoneyLists
  /** Null while nothing is known of the bills. */
  snapshot: MoneySnapshot | null
  onEdit: (account: ListedAccount) => void
}

/** What can be done with an account. A closed one can only be shown again, in its form. */
export function AccountActions({ account, lists, snapshot, onEdit }: AccountActionsProps) {
  const check = useSheet<ListedAccount>()
  const isCash = typeOf(lists, account)?.cash === true
  const move = moveOf(account, lists, snapshot)
  const edit = (
    <Button
      variant="secondary"
      size={account.closed ? "wide" : "default"}
      onClick={() => {
        onEdit(account)
      }}
    >
      <Icon name="edit" />
      Edit
    </Button>
  )
  if (account.closed) return edit
  return (
    <>
      <ButtonPair isThree>
        {move !== null && (
          <Button
            variant="secondary"
            disabled={move.draft === null}
            onClick={() => {
              const today = snapshot?.today ?? todayIn(now(), zoneHere())
              if (move.draft !== null) openEntryWith(move.draft({ id: newId(), today }))
            }}
          >
            <Icon name="swap" />
            {move.label}
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={() => {
            check.show(account)
          }}
        >
          <Icon name="check" />
          {isCash ? "Count it" : "Adjust"}
        </Button>
        {edit}
      </ButtonPair>
      <CheckSheet sheet={check} isCash={isCash} />
    </>
  )
}

interface Move {
  label: string
  /** Null while nobody knows what is on the bill, or it would fill in all that is owed. */
  draft: ((start: Parameters<typeof draftFrom>[1]) => Draft) | null
}

/** Money is moved out of an account, and to a debt as long as there is one. */
function moveOf(
  account: ListedAccount,
  lists: MoneyLists,
  snapshot: MoneySnapshot | null,
): Move | null {
  const { id, balance, behaviour, card } = account
  if (!behaviourOf(behaviour).owes)
    return { label: "Transfer", draft: (start) => draftFrom(id, start) }
  if (balance >= 0) return null
  if (card === null)
    return { label: "Pay", draft: (start) => draftToPayLoan(account, usualBank(lists), start) }
  const bill = openBillOf(id, snapshot)
  const { paidFromId } = bill ?? card
  const statementDate = bill?.statementDate ?? null
  return {
    label: "Pay bill",
    draft:
      bill === null
        ? null
        : (start) => draftToPay({ cardId: id, paidFromId, statementDate }, start),
  }
}
