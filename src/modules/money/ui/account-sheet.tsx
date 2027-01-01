"use client"

import { useState } from "react"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { ColourRow } from "@/components/patterns/colour-row"
import { FormField } from "@/components/patterns/form-field"
import { Icon } from "@/components/patterns/icon"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import { type Sheet, useSheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  type AccountInput,
  behaviourOf,
  isSetAside,
  type ListedAccount,
  type ListedType,
  type MoneyLists,
  namesakeIn,
} from "../domain"
import { type AccountDraft, checkDraft, type Problems, startDraft } from "./account-draft"
import { AccountFields } from "./account-fields"
import { AskingGoals } from "./asking-goals"
import { HeldWords, saveWords } from "./held-words"
import { PutBack } from "./put-back"
import { TakeAwayAccount } from "./take-away-account"
import { TypeSheet } from "./type-sheet"
import { useReopenAccount, useSaveAccount } from "./use-list-changes"
import { useHeld } from "./use-held"
import { useListsOfForm } from "./use-lists"

interface AccountSheetProps {
  sheet: Sheet<ListedAccount | null>
  /** What a new one is to begin with. */
  startType?: ListedType | undefined
  /** For a screen that goes on with it. The sheet then says nothing itself. */
  onSaved?: (account: Pick<ListedAccount, "id" | "behaviour">) => void
}

/** Adds an account, a card or a loan when it is about nothing yet, and changes one otherwise. */
export function AccountSheet({ sheet, startType, onSaved }: AccountSheetProps) {
  const { about: account, times, open, onOpenChange } = sheet
  const lists = useListsOfForm()
  return (
    <ResponsiveSheet
      open={open && lists !== undefined}
      onOpenChange={onOpenChange}
      title={account == null ? "New account or card" : "Edit account"}
    >
      {account !== undefined && lists !== undefined && (
        <>
          <AccountForm
            key={times}
            account={account}
            lists={lists}
            sheet={sheet}
            startType={startType}
            {...(onSaved && { onSaved })}
          />
          <AskingGoals isOpen={open} />
        </>
      )}
    </ResponsiveSheet>
  )
}

interface AccountFormProps extends AccountSheetProps {
  /** As it was when the form opened. */
  account: ListedAccount | null
  lists: MoneyLists
}

function AccountForm({ account, lists, sheet, startType, onSaved }: AccountFormProps) {
  const [draft, setDraft] = useState(() => startDraft(account, lists, startType))
  const [tried, setTried] = useState(false)
  const types = useSheet<ListedType | null>()
  const save = useSaveAccount()
  const reopen = useReopenAccount()

  const { behaviour, problems: all, input } = checkDraft(draft, account, lists)
  // A type that works in another way by now is said at once.
  const { typeId: noType } = all
  const atOnce: Problems = behaviour === null && noType !== undefined ? { typeId: noType } : {}
  const problems = tried ? all : atOnce
  const type = lists.types.find(({ id }) => id === draft.typeId)
  const change = (part: Partial<AccountDraft>) => {
    setDraft((now) => ({ ...now, ...part }))
    held.forget()
  }
  const asker = onSaved && { stored: () => undefined }
  const done = () => {
    sheet.onOpenChange(false)
  }
  const held = useHeld<AccountInput>({ mutate: save, open: sheet.open, onStored: done })
  // It is asked then which goal the money came from, and nobody wants to type all of it again.
  const mayAsk =
    account !== null &&
    behaviour !== null &&
    lists.goals.length > 0 &&
    isSetAside(account.behaviour) !== isSetAside(behaviour.id)

  const before = account && behaviourOf(account.behaviour)
  const now = lists.accounts.find(({ id }) => id === account?.id)
  const closed = lists.accounts.filter((one) => one.closed)
  const namesake = account === null ? namesakeIn(closed, draft.name) : null
  return (
    <SheetForm
      save={saveWords(
        held,
        account === null ? `Add ${inSentence(type?.name ?? "account")}` : "Save changes",
      )}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setTried(true)
        if (input === null) return
        if (mayAsk) {
          held.send(input)
          return
        }
        save(input, asker)
        onSaved?.(input)
        done()
      }}
      below={
        <>
          {now !== undefined && (
            <TakeAwayAccount
              account={now}
              accounts={lists.accounts}
              onDone={done}
              onOpen={sheet.show}
            />
          )}
          <TypeSheet
            sheet={types}
            onSaved={({ id, behaviour: worksAs }) => {
              change({ typeId: id, worksAs })
            }}
          />
        </>
      }
    >
      <FormField
        label="Type"
        {...(behaviour && { note: `${behaviour.title}. ${behaviour.result}.` })}
        {...(problems.typeId !== undefined && { error: problems.typeId })}
      >
        <ChoicePills
          label="Type"
          value={behaviour === null ? null : draft.typeId}
          onChange={(typeId) => {
            const chosen = lists.types.find(({ id }) => id === typeId)
            if (chosen !== undefined) change({ typeId, worksAs: chosen.behaviour })
          }}
          options={lists.types
            .filter((one) => before === null || before.canBecome(one.behaviour))
            .map(({ id, name, icon }) => ({ value: id, label: name, icon }))}
        >
          <Button
            variant="secondary"
            size="pill"
            onClick={() => {
              types.show(null)
            }}
          >
            <Icon name="plus" />
            New type
          </Button>
        </ChoicePills>
      </FormField>
      {before !== null && behaviour !== null && before.id !== behaviour.id && (
        <p role="status" className="text-sm">
          Past charts will be worked out again.
        </p>
      )}
      <FormField label="Name" {...(problems.name !== undefined && { error: problems.name })}>
        <Input
          autoComplete="off"
          placeholder={behaviour?.example}
          value={draft.name}
          onValueChange={(name) => {
            change({ name })
          }}
        />
      </FormField>
      {namesake !== null && (
        <PutBack
          what={`You closed ${namesake.name}.`}
          onShow={() => {
            reopen({ id: namesake.id, version: namesake.version }, asker)
            onSaved?.(namesake)
            done()
          }}
        />
      )}
      {account === null && (
        <FormField
          label={behaviour?.opening === "owe" ? "Owed now" : "In it now"}
          {...(problems.opening !== undefined && { error: problems.opening })}
        >
          <AmountInput
            typed={draft.opening}
            onType={(opening) => {
              change({ opening })
            }}
          />
        </FormField>
      )}
      {behaviour !== null && (
        <AccountFields
          behaviour={behaviour}
          account={account}
          draft={draft}
          problems={problems}
          accounts={lists.accounts}
          onChange={change}
        />
      )}
      {account?.payment?.stopped === true && !account.closed && account.balance < 0 && (
        <p role="status" className="text-sm">
          Its payment was stopped. Saving this starts it again.
        </p>
      )}
      <FormField label="Colour">
        <ColourRow
          label="Colour"
          value={draft.colour}
          onChange={(colour) => {
            change({ colour })
          }}
        />
      </FormField>
      {mayAsk && <HeldWords held={held} />}
    </SheetForm>
  )
}

/** "Credit card" inside a sentence, but "EMI card" as it is. */
const inSentence = (name: string) =>
  /^\p{Lu}\p{Lu}/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)
