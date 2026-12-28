"use client"

import { useState } from "react"
import { AmountInput } from "@/components/patterns/amount-input"
import { Box } from "@/components/patterns/box"
import { FormField } from "@/components/patterns/form-field"
import { ListRow, RowIcon, RowMark } from "@/components/patterns/list-row"
import { useSheet } from "@/components/patterns/use-sheet"
import { Input } from "@/components/ui/input"
import { behaviourOf, type ListedAccount, type ListedType, type MoneyLists } from "../domain"
import { checkDraft, startDraft } from "./account-draft"
import { Balance } from "./balance"
import { AccountSheet } from "./later"
import { useSaveAccount } from "./use-list-changes"

/* What the first run asks about accounts. */

interface FirstAccountProps {
  /** For the button that sends it. */
  id: string
  lists: MoneyLists
}

/** The one account that nobody can do without. Its name is there already, so it takes one figure. */
export function FirstAccount({ id, lists }: FirstAccountProps) {
  const bank = lists.types.find((type) => behaviourOf(type.behaviour).mayCount && !type.cash)
  const [draft, setDraft] = useState(() => startDraft(null, lists, bank))
  const [tried, setTried] = useState(false)
  const save = useSaveAccount()
  const { problems: all, input } = checkDraft(draft, null, lists)
  const { name, opening } = tried ? all : {}
  return (
    <form
      id={id}
      onSubmit={(event) => {
        event.preventDefault()
        setTried(true)
        if (input !== null) save(input)
      }}
    >
      <Box>
        <div className="grid gap-4 py-4">
          <FormField label="Name" {...(name !== undefined && { error: name })}>
            <Input
              autoComplete="off"
              value={draft.name}
              onValueChange={(typed) => {
                setDraft((now) => ({ ...now, name: typed }))
              }}
            />
          </FormField>
          <FormField label="In it now" {...(opening !== undefined && { error: opening })}>
            <AmountInput
              typed={draft.opening}
              onType={(typed) => {
                setDraft((now) => ({ ...now, opening: typed }))
              }}
            />
          </FormField>
        </div>
      </Box>
    </form>
  )
}

const plus = <RowIcon name="plus" />

/** The accounts so far, and what else somebody may have: cash, cards, and anything else. */
export function OwnAccounts({ lists: { accounts, types } }: { lists: MoneyLists }) {
  const sheet = useSheet<ListedAccount | null>()
  const [startType, setStartType] = useState<ListedType>()
  const open = accounts.filter(({ closed }) => !closed)
  const cash = types.find((type) => type.cash)
  const card = types.find(({ behaviour }) => {
    const { owes, addsInterest } = behaviourOf(behaviour)
    return owes && !addsInterest
  })
  const add = (type?: ListedType) => () => {
    setStartType(type)
    sheet.show(null)
  }
  return (
    <>
      <Box>
        {open.map((account) => {
          const type = types.find(({ id }) => id === account.typeId)
          return (
            <ListRow
              key={account.id}
              lead={<RowMark name={type?.icon ?? "other"} colour={account.colour} />}
              title={account.name}
              {...(type !== undefined && type.name !== account.name && { note: type.name })}
              value={<Balance account={account} />}
              onPress={() => {
                sheet.show(account)
              }}
            />
          )
        })}
        {cash !== undefined && !open.some((account) => account.cash) && (
          <ListRow lead={plus} title="Cash in hand" onPress={add(cash)} />
        )}
        {card !== undefined && (
          <ListRow
            lead={plus}
            title="Credit card"
            note="What you owe, and the days of its bill"
            onPress={add(card)}
          />
        )}
        <ListRow
          lead={plus}
          title="Another account"
          note="Savings, a wallet, a loan"
          onPress={add()}
        />
      </Box>
      <AccountSheet sheet={sheet} startType={startType} />
    </>
  )
}
