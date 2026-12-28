"use client"

import { openEntryWith } from "@/client/stores/entry"
import { todayIn } from "@/shared/date"
import { now, zoneHere } from "@/client/clock"
import { ButtonPair } from "@/components/patterns/button-pair"
import { Icon } from "@/components/patterns/icon"
import { useSheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import { draftFrom, draftToPay } from "@/modules/entry/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { newId } from "@/shared/id"
import type { ListedAccount } from "../domain"
import { openBillOf } from "./card-bill"
import { CheckSheet } from "./later"

interface AccountActionsProps {
  account: ListedAccount
  isCash: boolean
  /** Null while nothing is known of the bills. */
  snapshot: MoneySnapshot | null
  onEdit: (account: ListedAccount) => void
}

/** What can be done with the account in front. */
export function AccountActions({ account, isCash, snapshot, onEdit }: AccountActionsProps) {
  const { id, card, balance } = account
  const check = useSheet<ListedAccount>()
  const start = () => ({ id: newId(), today: snapshot?.today ?? todayIn(now(), zoneHere()) })
  return (
    <>
      <ButtonPair isThree>
        {card === null ? (
          <Button
            variant="secondary"
            onClick={() => {
              openEntryWith(draftFrom(id, start()))
            }}
          >
            <Icon name="swap" />
            Transfer
          </Button>
        ) : (
          balance < 0 && (
            <Button
              variant="secondary"
              onClick={() => {
                const statementDate = openBillOf(id, snapshot)?.statementDate ?? null
                openEntryWith(
                  draftToPay({ cardId: id, paidFromId: card.paidFromId, statementDate }, start()),
                )
              }}
            >
              <Icon name="swap" />
              Pay bill
            </Button>
          )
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
        <Button
          variant="secondary"
          onClick={() => {
            onEdit(account)
          }}
        >
          <Icon name="edit" />
          Edit
        </Button>
      </ButtonPair>
      <CheckSheet sheet={check} isCash={isCash} />
    </>
  )
}
