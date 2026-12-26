"use client"

import type { ReactNode } from "react"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { FormField } from "@/components/patterns/form-field"
import { SettingRow } from "@/components/patterns/setting-row"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  type AccountField,
  type Behaviour,
  canPay,
  fieldsOf,
  type ListedAccount,
  type MoneyLists,
} from "../domain"
import type { AccountDraft, Problems } from "./account-draft"

interface AccountFieldsProps {
  behaviour: Behaviour
  /** Null for a new one. */
  account: ListedAccount | null
  draft: AccountDraft
  problems: Problems
  accounts: MoneyLists["accounts"]
  onChange: (part: Partial<AccountDraft>) => void
}

/** Two of these stand side by side. With large text they take a line each. */
const isShort: readonly AccountField[] = ["statementDay", "dueDay", "payment", "rateBps"]

/** What this kind of account is asked, in the order of its behaviour. */
export function AccountFields({
  behaviour,
  account,
  draft,
  problems,
  accounts,
  onChange,
}: AccountFieldsProps) {
  const inField = (field: AccountField, label: string, control: ReactNode, note?: string) => (
    <FormField
      label={label}
      {...(note !== undefined && { note })}
      {...(problems[field] !== undefined && { error: problems[field] })}
    >
      {control}
    </FormField>
  )
  const day = (field: "statementDay" | "dueDay" | "paymentDay", label: string) =>
    inField(
      field,
      label,
      <Input
        inputMode="numeric"
        autoComplete="off"
        placeholder="1 to 28"
        value={draft[field]}
        onValueChange={(typed) => {
          onChange({ [field]: typed })
        }}
      />,
    )
  const payers = accounts.filter((one) => one.id !== draft.id && canPay(one))

  const draw: Record<AccountField, () => ReactNode> = {
    counts: () => (
      <SettingRow
        title="Count in safe to spend"
        control={
          <Switch
            checked={draft.counts}
            onCheckedChange={(counts) => {
              onChange({ counts })
            }}
          />
        }
      />
    ),
    statementDay: () => day("statementDay", "Bill closes on day"),
    dueDay: () => day("dueDay", "Paid on day"),
    paymentDay: () => day("paymentDay", "Paid on day"),
    billed: () =>
      inField(
        "billed",
        "On the bill that is out",
        <AmountInput
          typed={draft.billed}
          onType={(billed) => {
            onChange({ billed })
          }}
        />,
        "How much of what you owe is on the last bill. Leave it empty if that is paid.",
      ),
    limit: () =>
      inField(
        "limit",
        "Limit",
        <AmountInput
          typed={draft.limit}
          stored={account?.limit ?? null}
          placeholder="If you want to see how much is used"
          onType={(limit) => {
            onChange({ limit })
          }}
        />,
      ),
    payment: () =>
      inField(
        "payment",
        "Each month",
        <AmountInput
          typed={draft.payment}
          stored={account?.payment?.amount ?? null}
          onType={(payment) => {
            onChange({ payment })
          }}
        />,
      ),
    rateBps: () =>
      inField(
        "rateBps",
        "Interest, % a year",
        <Input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={draft.rate}
          onValueChange={(rate) => {
            onChange({ rate })
          }}
        />,
      ),
    paidFromId: () =>
      inField(
        "paidFromId",
        "Paid from",
        payers.length === 0 ? (
          <p className="text-muted-foreground">Add an account first that you can pay it from.</p>
        ) : (
          <ChoicePills
            label="Paid from"
            value={draft.paidFromId}
            onChange={(paidFromId) => {
              onChange({ paidFromId })
            }}
            options={payers.map(({ id, name }) => ({ value: id, label: name }))}
          />
        ),
      ),
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-2.5 gap-y-4 empty:hidden">
      {fieldsOf(behaviour, account === null).map((field) => (
        <div key={field} className={isShort.includes(field) ? undefined : "col-span-full"}>
          {draw[field]()}
        </div>
      ))}
    </div>
  )
}
