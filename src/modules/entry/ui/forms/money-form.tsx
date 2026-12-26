"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import { useEntryScreen } from "@/client/stores/entry"
import { useAnswer, useKept } from "@/client/use-answer"
import { AccountPicker } from "@/components/patterns/account-picker"
import { AddName } from "@/components/patterns/add-name"
import { AmountDisplay } from "@/components/patterns/amount-display"
import { CategoryGrid } from "@/components/patterns/category-grid"
import { ChipRow } from "@/components/patterns/chip-row"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { DayPicker } from "@/components/patterns/day-picker"
import { Icon } from "@/components/patterns/icon"
import { Keypad } from "@/components/patterns/keypad"
import { LineInput } from "@/components/patterns/line-input"
import { PanelChips } from "@/components/patterns/panel-chips"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { dayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import {
  type CategoryInput,
  categoryInput,
  categoryProblems,
  type EntryKind,
  type ListedAccount,
  type ListedCategory,
  type MoneyLists,
  shownCategories,
  smallerOf,
} from "@/modules/money/domain"
import { AccountSheet, Balance, CategorySheet, useLists, useSaveCategory } from "@/modules/money/ui"
import { type MoneySnapshot, timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { formatAmount } from "@/shared/money"
import {
  amountOf,
  type Draft,
  type DraftAction,
  effectText,
  mayPay,
  missing,
  newDraft,
  payingAccounts,
  reduceDraft,
} from "../../domain"
import { kinds } from "../kinds"
import { useSaveEntry } from "../use-save-entry"

/** Adds money that was spent or came in, on one screen. */
export function MoneyForm() {
  const [listsNow, snapshotNow] = [
    useLists(),
    useAnswer(timelineContracts.moneySnapshot, {}),
  ] as const
  const lists = useKept(listsNow)
  // Which day it is stays known when the figures cannot be read again.
  const today = useKept(snapshotNow)?.today
  if (lists === undefined || today === undefined) {
    const failed = [listsNow, snapshotNow].find((answer) => answer.is === "failed")
    return failed?.is === "failed" ? (
      <TryAgain why={failed.why} onRetry={failed.retry} />
    ) : (
      <RowsLoading />
    )
  }
  return (
    <Money
      lists={lists}
      today={today}
      snapshot={snapshotNow.is === "there" ? snapshotNow.data : null}
      isUnknown={snapshotNow.is === "failed"}
    />
  )
}

interface MoneyProps {
  lists: MoneyLists
  today: DateKey
  snapshot: MoneySnapshot | null
  /** The figures could not be read, so what an entry does to them cannot be said. */
  isUnknown: boolean
}

function Money({ lists, today, snapshot, isUnknown }: MoneyProps) {
  const { draft: written, mode, saving, said } = useEntryScreen()
  const [id] = useState(newId)
  const draft = written ?? newDraft({ id, mode, today }, lists)
  const write = useWriteAmount()
  const save = useSaveEntry()
  const form = useRef<HTMLDivElement>(null)

  const change = (action: DraftAction) => {
    // Two keys can come before the next drawing, so each starts from what is stored.
    useEntryScreen.setState((now) =>
      now.saving ? now : { draft: reduceDraft(now.draft ?? draft, action, lists), said: null },
    )
  }
  const focusAmount = () => {
    form.current?.querySelector<HTMLElement>("[role=textbox]")?.focus({ preventScroll: true })
  }
  useEffect(() => {
    // A frame later the sheet knows which button opened it, and gives the focus back there.
    const frame = requestAnimationFrame(focusAmount)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [])

  const need = missing(draft, lists)
  const isReady = need === null && !saving
  const send = (then: "close" | "next") => {
    // Two taps can come before the next drawing.
    if (!isReady || useEntryScreen.getState().saving) return
    save(draft, lists, then)
    if (then === "next") focusAmount()
  }

  const { amount } = amountOf(draft.keypad)
  const effect = snapshot === null ? "" : effectText(snapshot, draft, write)
  return (
    <div
      ref={form}
      className="flex min-h-full flex-1 flex-col pair:grid pair:flex-none pair:grid-cols-[minmax(0,1fr)_20rem] pair:grid-rows-[repeat(4,auto)_1fr] pair:gap-x-6.5 pair:pt-5.5"
    >
      <Right>
        <ChoiceRow
          label="Kind"
          value={kinds.find(({ value }) => value === draft.mode)?.value ?? "out"}
          onChange={(chosen) => {
            change({ do: "mode", mode: chosen })
          }}
          options={kinds.map(({ value, label }) => ({ value, label }))}
        />
      </Right>
      <Right className="px-0.5 pt-2 short:pt-1">
        <AmountDisplay
          written={draft.keypad.written}
          amount={amount}
          onEnter={() => {
            send("close")
          }}
          wrong={said?.wrong === true ? said.words : undefined}
        >
          {said?.words ??
            (isUnknown && need === null
              ? "What is safe to spend cannot be worked out now."
              : effect)}
        </AmountDisplay>
        <LineInput
          icon="edit"
          label="Note"
          placeholder="Add a note"
          maxLength={120}
          enterKeyHint="done"
          value={draft.note}
          onValueChange={(note) => {
            change({ do: "note", note })
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            focusAmount()
          }}
        />
      </Right>
      <Categories
        // A name that is half-typed belongs to one category.
        key={draft.mode}
        draft={draft}
        lists={lists}
        change={change}
      />
      <Right>
        <Panels draft={draft} lists={lists} today={today} change={change} />
      </Right>
      <Right className="sticky bottom-0 mt-auto flex flex-wrap gap-2 bg-popover pt-1.5 pb-[calc(6px+var(--safe-bottom))] pair:pb-6">
        <Button
          variant="secondary"
          className="min-h-12.5 flex-[1_1_7rem] px-2 short:min-h-11.5"
          disabled={!isReady}
          onClick={() => {
            send("next")
          }}
        >
          Save and next
        </Button>
        <SaveButton
          need={need}
          amount={amount}
          disabled={!isReady}
          onPress={() => {
            send("close")
          }}
        />
      </Right>
    </div>
  )
}

/** A part that stands beside the categories where there is room for two columns. */
const Right = ({ className = "", children }: { className?: string; children: ReactNode }) => (
  <div className={`shrink-0 pair:col-start-2 ${className}`}>{children}</div>
)

interface SaveButtonProps {
  need: string | null
  amount: number | null
  disabled: boolean
  onPress: () => void
}

/** Says what it will save, or what is missing before it can. */
function SaveButton({ need, amount, disabled, onPress }: SaveButtonProps) {
  const { sign, grouping } = usePreferences()
  return (
    <Button
      className="min-h-12.5 flex-[1.35_1_9rem] px-2 short:min-h-11.5"
      disabled={disabled}
      onClick={onPress}
    >
      {need ?? `Save ${formatAmount(amount ?? 0, { sign, grouping })}`}
    </Button>
  )
}

interface PartProps {
  draft: Draft
  lists: MoneyLists
  change: (action: DraftAction) => void
}

/** The categories, and the smaller ones of the one that is picked. */
function Categories({ draft: { mode, categoryId }, lists, change }: PartProps) {
  const sheet = useSheet<ListedCategory | ListedCategory["kind"]>()
  const { categories } = lists
  const kind = mode === "in" ? "in" : "out"
  const picked = categories.find(({ id }) => id === categoryId)
  const main = categories.find(({ id }) => id === picked?.parentId) ?? picked
  const shown = shownCategories(categories).filter((one) => one.kind === kind)
  const pick = (id: string) => {
    change({ do: "category", categoryId: id })
  }
  return (
    <div className="contents pair:col-start-1 pair:row-span-5 pair:row-start-1 pair:flex pair:flex-col pair:gap-2.5 pair:pb-6">
      <CategoryGrid
        label="Category"
        value={main?.id ?? null}
        onChange={pick}
        options={shown.map(({ id, name, icon }) => ({
          value: id,
          label: name,
          icon: icon ?? "other",
        }))}
        onNew={() => {
          sheet.show(kind)
        }}
      />
      {main?.kind === "out" && !main.hidden ? (
        <Smaller
          key={main.id}
          main={main}
          categories={categories}
          value={categoryId}
          onPick={pick}
        />
      ) : (
        // Its place is kept, so that nothing moves when it comes.
        <div className="min-h-12 shrink-0" />
      )}
      <CategorySheet sheet={sheet} onSaved={pick} />
    </div>
  )
}

interface SmallerProps {
  main: ListedCategory
  categories: MoneyLists["categories"]
  value: string | null
  onPick: (id: string) => void
}

function Smaller({ main, categories, value, onPick }: SmallerProps) {
  const [typed, setTyped] = useState<string>()
  const field = useRef<HTMLInputElement>(null)
  const isTyping = typed !== undefined
  useEffect(() => {
    if (isTyping) field.current?.focus()
  }, [isTyping])
  const save = useSaveCategory()
  const smaller = smallerOf(categories, main.id)

  const add = () => {
    const { id, version, kind, name, icon } = main
    const made = { id: newId(), name: typed ?? "" }
    const input: CategoryInput = {
      ...{ id, version, kind, name, icon: icon ?? "other" },
      smaller: [...smaller.map((one) => ({ id: one.id, name: one.name })), made],
    }
    const read = categoryInput.safeParse(input)
    const wrong = read.success
      ? categoryProblems(read.data, categories).smaller
      : read.error.issues[0]?.message
    if (wrong !== undefined || !read.success) {
      useEntryScreen.setState({ said: { words: wrong ?? "", wrong: true } })
      return
    }
    save(read.data, { stored: () => undefined })
    setTyped(undefined)
    onPick(made.id)
  }
  return (
    <ChipRow
      label={`Smaller categories of ${main.name}`}
      chips={smaller.filter(({ hidden }) => !hidden).map(({ id, name }) => ({ id, name }))}
      value={value}
      onPress={(id) => {
        onPick(id === value ? main.id : id)
      }}
    >
      {isTyping ? (
        <AddName
          ref={field}
          label="Smaller category"
          placeholder="Smaller category"
          typed={typed}
          onType={setTyped}
          onAdd={add}
        />
      ) : (
        <Button
          variant="secondary"
          size="pill"
          className="text-sm whitespace-nowrap"
          onClick={() => {
            setTyped("")
          }}
        >
          <Icon name="plus" />
          {smaller.length > 0 ? "New" : "Add a smaller category"}
        </Button>
      )}
    </ChipRow>
  )
}

/** What is chosen in the space of the keypad. */
function Panels({ draft, lists, today, change }: PartProps & { today: DateKey }) {
  const [open, setOpen] = useState<"account" | "when" | null>(null)
  const sheet = useSheet<ListedAccount | null>()
  const { mode, accountId, date } = draft
  const accounts = payingAccounts(lists, draft)
  const iconOf = new Map(lists.types.map(({ id, icon }) => [id, icon]))
  const label = labelOfAccount[mode]
  return (
    <>
      <PanelChips
        open={open}
        onOpen={setOpen}
        rest={
          <Keypad
            onKey={(key) => {
              setOpen(null)
              change({ do: "key", key })
            }}
          />
        }
        panels={[
          {
            id: "account",
            label,
            value: accounts.find(({ id }) => id === accountId)?.name ?? "Choose",
            width: 1.25,
            content: (close) => (
              <AccountPicker
                label={label}
                accounts={accounts.map((account) => ({
                  id: account.id,
                  name: account.name,
                  icon: iconOf.get(account.typeId) ?? "wallet",
                  colour: account.colour,
                  note: <Balance account={account} quiet />,
                }))}
                value={accountId}
                onPick={(id) => {
                  change({ do: "account", accountId: id })
                  close()
                }}
                onNew={() => {
                  sheet.show(null)
                }}
              />
            ),
          },
          {
            id: "when",
            label: "When",
            value: dayText(date, today),
            width: 0.85,
            content: (close) => (
              <DayPicker
                value={date}
                today={today}
                onPick={(day) => {
                  change({ do: "date", date: day })
                }}
                onDone={close}
              />
            ),
          },
        ]}
      />
      <AccountSheet
        sheet={sheet}
        onSaved={({ id, behaviour }) => {
          setOpen(null)
          if (mayPay(mode, { behaviour, closed: false })) change({ do: "account", accountId: id })
        }}
      />
    </>
  )
}

const labelOfAccount: Record<EntryKind, string> = {
  out: "Paid with",
  in: "Into",
  back: "Into",
  move: "From",
}
