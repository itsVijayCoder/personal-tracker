"use client"

import { useEntryScreen } from "@/client/stores/entry"
import { useAnswer } from "@/client/use-answer"
import { AddInPlace } from "@/components/patterns/add-name"
import { CategoryGrid } from "@/components/patterns/category-grid"
import { ChipRow } from "@/components/patterns/chip-row"
import { Icon } from "@/components/patterns/icon"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import {
  type CategoryInput,
  categoryInput,
  categoryProblems,
  type ListedCategory,
  moneyContracts,
  type MoneyLists,
  shownCategories,
  smallerOf,
} from "@/modules/money/domain"
import { CategorySheet, useSaveCategory } from "@/modules/money/ui"
import { newId } from "@/shared/id"
import type { PartProps } from "./part"

/** Not a category: it gives money back to one of those that it was spent in. */
const refund = { value: "refund", label: "Refund", icon: "subscription" } as const

/** The categories, and below them what the one that is picked leaves to choose. */
export function Categories({ draft, lists, change }: PartProps) {
  const sheet = useSheet<ListedCategory | ListedCategory["kind"]>()
  const { mode, categoryId, editing } = draft
  const { categories } = lists
  const isRefund = mode === "back"
  const kind = mode === "out" ? "out" : "in"
  const picked = categories.find(({ id }) => id === categoryId)
  const main = categories.find(({ id }) => id === picked?.parentId) ?? picked
  // An old entry keeps a category that was hidden since, and still says which it is.
  const kept = categories.find(({ id }) => id === editing?.categoryId)
  const isKept = ({ id }: ListedCategory) => id === kept?.id || id === kept?.parentId
  const shown = (of: ListedCategory["kind"]) => {
    const all = shownCategories(categories)
    return categories.filter(
      (one) => one.kind === of && (all.includes(one) || (one.parentId === null && isKept(one))),
    )
  }
  const pick = (id: string) => {
    change({ do: "category", categoryId: id })
  }
  const pickInGrid = (id: string) => {
    if (id === refund.value) {
      change({ do: "mode", mode: "back" })
      return
    }
    if (isRefund) change({ do: "mode", mode: "in" })
    pick(id)
  }
  return (
    <div className="contents pair:col-start-1 pair:row-span-5 pair:row-start-1 pair:flex pair:flex-col pair:gap-2.5 pair:pb-6">
      <CategoryGrid
        label="Category"
        value={isRefund ? refund.value : (main?.id ?? null)}
        onChange={pickInGrid}
        options={[
          ...shown(kind).map(({ id, name, icon }) => ({
            value: id,
            label: name,
            icon: icon ?? "other",
          })),
          ...(kind === "in" ? [refund] : []),
        ]}
        onNew={() => {
          sheet.show(kind)
        }}
      />
      {isRefund ? (
        <ChipRow
          label="What it was spent on"
          chips={shown("out").map(({ id, name, icon }) => ({ id, name, icon: icon ?? "other" }))}
          value={main?.id ?? null}
          onPress={pick}
        />
      ) : main?.kind === "out" ? (
        <Smaller
          key={main.id}
          main={main}
          categories={categories}
          keptId={kept?.id}
          value={categoryId}
          onPick={pick}
        />
      ) : mode === "out" && main === undefined ? (
        <Again {...{ draft, lists, change }} />
      ) : (
        // Its place is kept, so that nothing moves when it comes.
        <div className="min-h-12 shrink-0" />
      )}
      <CategorySheet sheet={sheet} onSaved={pickInGrid} />
    </div>
  )
}

/** What is bought most, one tap to fill in. */
function Again({ lists: { categories }, change }: PartProps) {
  const answer = useAnswer(moneyContracts.oftenBought, {})
  const { hidden } = usePreferences()
  const write = useWriteAmount()
  const bought = answer.is === "there" ? answer.data.bought : []
  if (bought.length === 0) return <div className="min-h-12 shrink-0" />
  return (
    <ChipRow
      label="Add again"
      chips={bought.map(({ id, note, amount, categoryId }) => {
        const name = note || categories.find((one) => one.id === categoryId)?.name || "Expense"
        return { id, name: hidden ? name : `${name} ${write(amount)}`, icon: "subscription" }
      })}
      onPress={(id) => {
        const entry = bought.find((one) => one.id === id)
        if (entry !== undefined) change({ do: "again", entry })
      }}
    />
  )
}

interface SmallerProps {
  main: ListedCategory
  categories: MoneyLists["categories"]
  /** The one that the entry had, which stays. */
  keptId: string | undefined
  value: string | null
  onPick: (id: string) => void
}

function Smaller({ main, categories, keptId, value, onPick }: SmallerProps) {
  const save = useSaveCategory()
  const smaller = smallerOf(categories, main.id)

  const add = (typed: string) => {
    const { id, version, kind, name, icon, budget } = main
    const made = { id: newId(), name: typed }
    const input: CategoryInput = {
      ...{ id, version, kind, name, icon: icon ?? "other", budget },
      smaller: [...smaller.map((one) => ({ id: one.id, name: one.name })), made],
    }
    const read = categoryInput.safeParse(input)
    const wrong = read.success
      ? categoryProblems(read.data, categories).smaller
      : read.error.issues[0]?.message
    if (wrong !== undefined || !read.success) {
      useEntryScreen.setState({ said: { words: wrong ?? "", wrong: true } })
      return false
    }
    save(read.data, { stored: () => undefined })
    onPick(made.id)
    return true
  }
  return (
    <ChipRow
      label={`Smaller categories of ${main.name}`}
      chips={smaller
        .filter(({ id, hidden }) => id === keptId || !(hidden || main.hidden))
        .map(({ id, name }) => ({ id, name }))}
      value={value}
      onPress={(id) => {
        onPick(id === value ? main.id : id)
      }}
    >
      {!main.hidden && (
        <AddInPlace field="Smaller category" onAdd={add}>
          {(start) => (
            <Button
              variant="secondary"
              size="pill"
              className="text-sm whitespace-nowrap"
              onClick={start}
            >
              <Icon name="plus" />
              {smaller.length > 0 ? "New" : "Add a smaller category"}
            </Button>
          )}
        </AddInPlace>
      )}
    </ChipRow>
  )
}
