"use client"

import { type ReactNode, useState } from "react"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChipRow } from "@/components/patterns/chip-row"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { FormField } from "@/components/patterns/form-field"
import { SettingRow } from "@/components/patterns/setting-row"
import { SheetForm } from "@/components/patterns/sheet-form"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { mayPay } from "@/modules/entry/domain"
import { mayHaveGoal, type MoneyLists, shownCategories, smallerOf } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import { lastDayAhead, type Repeating } from "../domain"
import { CancelLink, HowOften } from "./how-often"
import {
  categoryOfDraft,
  checkItem,
  type ItemDraft,
  newItem,
  type NewKind,
  startItem,
} from "./item-draft"
import { useSaveItem } from "./use-item-changes"

const nouns = { bill: "bill", subscription: "subscription", income: "income", move: "transfer" }
const dayLabels = { out: "Due next on", in: "Comes next on", move: "Next on" } as const
const accountLabels = { out: "Paid with", in: "Into", move: "From" } as const

interface ItemFormProps {
  about: Repeating | NewKind
  lists: MoneyLists
  today: DateKey
  hasMainIncome: boolean
  onDone: () => void
  /** What takes it away. */
  children?: ReactNode
}

/** Everything about something that repeats, or that happens once on a day to come. */
export function ItemForm({ about, lists, today, hasMainIncome, onDone, children }: ItemFormProps) {
  const before = typeof about === "string" ? null : about
  const [draft, setDraft] = useState<ItemDraft>(() =>
    typeof about === "string" ? newItem(about, { lists, today, hasMainIncome }) : startItem(about),
  )
  const [tried, setTried] = useState(false)
  const save = useSaveItem()
  const { problems: all, input } = checkItem(draft, { before, lists, today })
  const problems = tried ? all : {}
  const change = (part: Partial<ItemDraft>) => {
    setDraft((now) => ({ ...now, ...part }))
  }
  const { entryKind: kind, label } = draft
  const errorOf = (field: keyof typeof all) =>
    problems[field] === undefined ? {} : { error: problems[field] }
  const toggle = (title: string, note: string, field: "isMainIncome" | "isTrial" | "tracksUse") => (
    <SettingRow
      title={title}
      note={note}
      control={
        <Switch
          checked={draft[field]}
          onCheckedChange={(is) => {
            change({ [field]: is })
          }}
        />
      }
    />
  )
  return (
    <SheetForm
      save={before === null ? `Add ${nouns[label]}` : "Save changes"}
      onSave={() => {
        setTried(true)
        if (input === null) return
        save(input)
        onDone()
      }}
      below={children}
    >
      <FormField label="Name" {...errorOf("name")}>
        <Input
          autoComplete="off"
          placeholder={{ bill: "Rent", subscription: "Films", income: "Salary", move: "" }[label]}
          value={draft.name}
          onValueChange={(name) => {
            change({ name })
          }}
        />
      </FormField>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-2.5 gap-y-4">
        <FormField label="Amount" {...errorOf("amount")}>
          <AmountInput
            typed={draft.amount}
            stored={before?.item.amount ?? null}
            onType={(amount) => {
              change({ amount })
            }}
          />
        </FormField>
        <FormField label={dayLabels[kind]} {...errorOf("startsOn")}>
          <Input
            type="date"
            min={today}
            max={lastDayAhead(today)}
            value={draft.startsOn}
            onValueChange={(startsOn) => {
              change({ startsOn })
            }}
          />
        </FormField>
      </div>
      <div className="divide-y divide-border">
        <HowOften
          repeat={draft.repeat}
          onChange={(repeat) => {
            change({ repeat })
          }}
        />
        {label === "income" &&
          draft.repeat !== null &&
          toggle("Main income", "Safe to spend has to last until it comes", "isMainIncome")}
        {label === "subscription" && (
          <>
            {toggle("Free trial", "Nothing is charged before the day above", "isTrial")}
            {toggle("Track its use", "Turn it off for what is always on", "tracksUse")}
          </>
        )}
      </div>
      <Accounts {...{ draft, lists, change }} side="accountId" {...errorOf("accountId")} />
      {kind === "move" ? (
        <Accounts {...{ draft, lists, change }} side="toAccountId" {...errorOf("toAccountId")} />
      ) : (
        <CategoryChoice {...{ draft, lists, change }} {...errorOf("categoryId")} />
      )}
      <GoalOfItem {...{ draft, lists, change }} />
      {label === "subscription" && (
        <CancelLink
          value={draft.cancelUrl}
          onChange={(cancelUrl) => {
            change({ cancelUrl })
          }}
          isWrong={problems.cancelUrl !== undefined}
        />
      )}
    </SheetForm>
  )
}

interface PartProps {
  draft: ItemDraft
  lists: MoneyLists
  change: (part: Partial<ItemDraft>) => void
  error?: string
}

function Accounts({
  draft,
  lists,
  change,
  error,
  side,
}: PartProps & { side: "accountId" | "toAccountId" }) {
  const { entryKind: kind } = draft
  const isMove = kind === "move"
  const label = side === "accountId" ? accountLabels[kind] : "To"
  // One that was closed since still says which it is.
  const accounts = lists.accounts.filter(
    (one) => (isMove ? !one.closed : mayPay(kind, one)) || one.id === draft[side],
  )
  return (
    <FormField label={label} {...(error !== undefined && { error })}>
      <ChoicePills
        label={label}
        value={draft[side]}
        onChange={(id) => {
          change({ [side]: id })
        }}
        options={[...accounts, ...(isMove ? lists.people : [])].map(({ id, name }) => ({
          value: id,
          label: name,
        }))}
      />
    </FormField>
  )
}

/** Which goal it saves for, or takes from. Only where it changes what is set aside. */
function GoalOfItem({ draft, lists: { accounts, goals }, change }: PartProps) {
  const choices = goals.filter(({ id, ended }) => !ended || id === draft.goalId)
  if (choices.length === 0 || !mayHaveGoal(draft, accounts)) return null
  return (
    <FormField label="Goal">
      <ChoicePills
        label="Goal"
        value={draft.goalId ?? "none"}
        onChange={(id) => {
          change({ goalId: id === "none" ? null : id })
        }}
        options={[
          { value: "none", label: "No goal" },
          ...choices.map(({ id, name }) => ({ value: id, label: name })),
        ]}
      />
    </FormField>
  )
}

function CategoryChoice({ draft, lists, change, error }: PartProps) {
  const { categories } = lists
  const kind = draft.entryKind === "in" ? "in" : "out"
  const picked = categories.find(({ id }) => id === categoryOfDraft(draft, lists))
  const main = categories.find(({ id }) => id === picked?.parentId) ?? picked
  const all = shownCategories(categories).filter((one) => one.kind === kind)
  const smaller =
    main === undefined
      ? []
      : smallerOf(categories, main.id).filter(({ id, hidden }) => !hidden || id === picked?.id)
  return (
    <div>
      <FormField label="Category" {...(error !== undefined && { error })}>
        <ChoicePills
          label="Category"
          value={main?.id ?? null}
          onChange={(categoryId) => {
            change({ categoryId })
          }}
          options={[...all, ...(main && !all.includes(main) ? [main] : [])].map(
            ({ id, name, icon }) => ({ value: id, label: name, icon: icon ?? "other" }),
          )}
        />
      </FormField>
      {main !== undefined && smaller.length > 0 && (
        <ChipRow
          label={`Smaller categories of ${main.name}`}
          chips={smaller.map(({ id, name }) => ({ id, name }))}
          value={picked?.id ?? null}
          onPress={(id) => {
            change({ categoryId: id === picked?.id ? main.id : id })
          }}
        />
      )}
    </div>
  )
}
