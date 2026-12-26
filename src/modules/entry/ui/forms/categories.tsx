"use client"

import { useEntryScreen } from "@/client/stores/entry"
import { AddInPlace } from "@/components/patterns/add-name"
import { CategoryGrid } from "@/components/patterns/category-grid"
import { ChipRow } from "@/components/patterns/chip-row"
import { Icon } from "@/components/patterns/icon"
import { useSheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import {
  type CategoryInput,
  categoryInput,
  categoryProblems,
  type ListedCategory,
  type MoneyLists,
  shownCategories,
  smallerOf,
} from "@/modules/money/domain"
import { CategorySheet, useSaveCategory } from "@/modules/money/ui"
import { newId } from "@/shared/id"
import type { PartProps } from "./part"

/** The categories, and the smaller ones of the one that is picked. */
export function Categories({ draft: { mode, categoryId }, lists, change }: PartProps) {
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
  const save = useSaveCategory()
  const smaller = smallerOf(categories, main.id)

  const add = (typed: string) => {
    const { id, version, kind, name, icon } = main
    const made = { id: newId(), name: typed }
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
      return false
    }
    save(read.data, { stored: () => undefined })
    onPick(made.id)
    return true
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
    </ChipRow>
  )
}
