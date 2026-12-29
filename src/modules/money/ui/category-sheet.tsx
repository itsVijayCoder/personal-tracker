"use client"

import { useState } from "react"
import { AmountInput } from "@/components/patterns/amount-input"
import { FormField } from "@/components/patterns/form-field"
import { NameChips } from "@/components/patterns/name-chips"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import { newId } from "@/shared/id"
import {
  alwaysStays,
  type CategoryInput,
  categoryInput,
  categoryProblems,
  isUsedCategory,
  type ListedCategory,
  manyUses,
  type MoneyLists,
  namesakeIn,
  smallerOf,
} from "../domain"
import { readBudget } from "./budget-sheets"
import { NameAndIcon } from "./name-and-icon"
import { PutBack } from "./put-back"
import { useRemoveCategory, useSaveCategory, useShowCategory } from "./use-list-changes"
import { useListsOfForm } from "./use-lists"

type Kind = ListedCategory["kind"]

interface CategorySheetProps {
  sheet: Sheet<ListedCategory | Kind>
  /** For a screen that goes on with it. The sheet then says nothing itself. */
  onSaved?: (id: string) => void
}

/** Adds a category of a kind, or changes one with the smaller ones inside it. */
export function CategorySheet({ sheet, onSaved }: CategorySheetProps) {
  const { about = "out", times, open, onOpenChange } = sheet
  const lists = useListsOfForm()
  const [category, kind] = typeof about === "string" ? [null, about] : [about, about.kind]
  const titleOfNew = kind === "in" ? "New income category" : "New category"
  return (
    <ResponsiveSheet
      open={open && lists !== undefined}
      onOpenChange={onOpenChange}
      title={category === null ? titleOfNew : "Edit category"}
    >
      {lists !== undefined && (
        <CategoryForm
          key={times}
          category={category}
          kind={kind}
          categories={lists.categories}
          onDone={() => {
            onOpenChange(false)
          }}
          {...(onSaved && { onSaved })}
        />
      )}
    </ResponsiveSheet>
  )
}

interface CategoryFormProps extends Pick<CategorySheetProps, "onSaved"> {
  /** As it was when the form opened. Null for a new one. */
  category: ListedCategory | null
  kind: Kind
  categories: MoneyLists["categories"]
  onDone: () => void
}

function CategoryForm({ category, kind, categories, onDone, onSaved }: CategoryFormProps) {
  const [draft, setDraft] = useState<CategoryInput>(() => ({
    id: category?.id ?? newId(),
    version: category?.version ?? 0,
    kind,
    name: category?.name ?? "",
    icon: category?.icon ?? "star",
    budget: category?.budget ?? null,
    smaller:
      category === null
        ? []
        : smallerOf(categories, category.id).map(({ id, name }) => ({ id, name })),
  }))
  /** A smaller one that is still being typed. It is meant as well when the form is saved. */
  const [typed, setTyped] = useState("")
  const [typedBudget, setTypedBudget] = useState<string>()
  const [tried, setTried] = useState(false)
  const save = useSaveCategory()
  const show = useShowCategory()
  const asker = onSaved && { stored: () => undefined }

  const change = (part: Partial<CategoryInput>) => {
    setDraft((now) => ({ ...now, ...part }))
  }
  const { budget, problem: budgetProblem } = readBudget(typedBudget, draft.budget)
  const withTyped = (): CategoryInput =>
    typed.trim() === ""
      ? draft
      : { ...draft, smaller: [...draft.smaller, { id: newId(), name: typed }] }

  const problemsOf = (input: CategoryInput) => {
    const issues = categoryInput.safeParse(input).error?.issues ?? []
    const about = (field: string) => issues.find(({ path }) => path[0] === field)?.message
    return {
      name: about("name"),
      smaller: about("smaller"),
      ...categoryProblems(input, categories),
    }
  }
  const problems = problemsOf(draft)
  const gone = smallerOf(categories, draft.id).filter(
    ({ id, uses }) => uses > 0 && !draft.smaller.some((one) => one.id === id),
  )
  const hidden = categories.filter((one) => one.hidden && one.kind === kind)
  const namesake = category === null ? namesakeIn(hidden, draft.name) : null
  return (
    <SheetForm
      save={category === null ? "Add category" : "Save changes"}
      onSave={() => {
        const input = withTyped()
        setTried(true)
        setDraft(input)
        setTyped("")
        const { name, smaller } = problemsOf(input)
        if ((name ?? smaller ?? budgetProblem) !== undefined) return
        save(categoryInput.parse({ ...input, budget }), asker)
        onSaved?.(input.id)
        onDone()
      }}
      below={
        category !== null && (
          <TakeAwayCategory category={category} categories={categories} onDone={onDone} />
        )
      }
    >
      <NameAndIcon
        draft={draft}
        onChange={change}
        example={kind === "in" ? "Rent received" : "Pets"}
        problem={tried ? problems.name : undefined}
      >
        {namesake !== null && (
          <PutBack
            what={`You hid ${namesake.name}.`}
            onShow={() => {
              show({ id: namesake.id, version: namesake.version }, asker)
              onSaved?.(namesake.id)
              onDone()
            }}
          />
        )}
        {kind === "out" && (
          <FormField
            label="Monthly budget"
            {...(tried && budgetProblem !== undefined && { error: budgetProblem })}
          >
            <AmountInput
              typed={typedBudget}
              stored={draft.budget}
              onType={setTypedBudget}
              placeholder="No budget"
            />
          </FormField>
        )}
        {kind === "out" && (
          <FormField
            label="Smaller categories inside it"
            {...(problems.smaller !== undefined && { error: problems.smaller })}
            {...(gone.length > 0 && {
              note: gone.map(({ name, uses }) => movedText(name, uses, draft.name)).join(" "),
            })}
          >
            <NameChips
              names={draft.smaller}
              onRemove={(id) => {
                change({ smaller: draft.smaller.filter((one) => one.id !== id) })
              }}
              typed={typed}
              onType={setTyped}
              onAdd={() => {
                setDraft(withTyped())
                setTyped("")
              }}
              placeholder={draft.smaller.length > 0 ? "Add one" : "Vet"}
            />
          </FormField>
        )}
      </NameAndIcon>
    </SheetForm>
  )
}

function movedText(name: string, uses: number, main: string) {
  if (uses === 1) return `${name} is used once. That goes to ${main}.`
  const times = uses < manyUses ? `${uses} times` : `${manyUses} times or more`
  return `${name} is used ${times}. Those go to ${main}.`
}

interface TakeAwayCategoryProps {
  category: ListedCategory
  categories: MoneyLists["categories"]
  onDone: () => void
}

/** Hides a category that is used, and deletes one that is not. */
function TakeAwayCategory({ category, categories, onDone }: TakeAwayCategoryProps) {
  const remove = useRemoveCategory()
  const show = useShowCategory()
  const { id, version, hidden } = category
  if (alwaysStays(category)) return null
  return (
    <Button
      variant={hidden ? "secondary" : "destructive"}
      size="wide"
      onClick={() => {
        ;(hidden ? show : remove)({ id, version })
        onDone()
      }}
    >
      {hidden
        ? "Show it again"
        : isUsedCategory(categories, id)
          ? "Hide this category"
          : "Delete this category"}
    </Button>
  )
}
