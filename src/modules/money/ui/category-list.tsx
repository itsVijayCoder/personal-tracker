"use client"

import { useState } from "react"
import { Amount } from "@/components/patterns/amount"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { ListEditor } from "@/components/patterns/list-editor"
import { RowMark } from "@/components/patterns/list-row"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { type ListedCategory, mayHaveBudget, type MoneyLists, smallerOf } from "../domain"
import { CategorySheet } from "./later"
import { useReorder } from "./use-list-changes"
import { WithLists } from "./with-lists"

type Kind = ListedCategory["kind"]

function noteOf({ categories }: MoneyLists, { id, kind, hidden }: ListedCategory): string {
  if (hidden) return "Hidden"
  if (kind === "in") return "Counts as income"
  const names = smallerOf(categories, id).map(({ name }) => name)
  return names.length > 0 ? names.join(", ") : "No smaller categories"
}

/** The main categories, of expenses or of income. */
export function CategoryList() {
  const [kind, setKind] = useState<Kind>("out")
  const sheet = useSheet<ListedCategory | Kind>()
  const reorder = useReorder()
  return (
    <>
      <div className="mb-3">
        <ChoiceRow
          label="Show"
          value={kind}
          onChange={setKind}
          options={[
            { value: "out", label: "Expense" },
            { value: "in", label: "Income" },
          ]}
        />
      </div>
      <WithLists>
        {(lists) => (
          <>
            <ListEditor
              key={kind}
              items={lists.categories.filter((one) => one.kind === kind && one.parentId === null)}
              row={(category) => ({
                lead: <RowMark name={category.icon ?? "other"} />,
                note: noteOf(lists, category),
                tone: category.hidden ? "off" : "plain",
                ...(category.budget !== null &&
                  !category.hidden && { value: <Amount value={category.budget} /> }),
              })}
              onAdd={() => {
                sheet.show(kind)
              }}
              onEdit={sheet.show}
              onReorder={(ids) => {
                reorder({ list: kind, ids: [...ids] })
              }}
              addLabel="New category"
              empty="No categories yet. Add the one you spend most on first."
            />
            {kind === "out" && <Together lists={lists} />}
          </>
        )}
      </WithLists>
      <CategorySheet sheet={sheet} />
    </>
  )
}

/** Whether the budgets of the categories fit into the one of the month. */
function Together({ lists: { categories, monthlyBudget } }: { lists: MoneyLists }) {
  const write = useWriteAmount()
  const budgets = categories.filter(mayHaveBudget).flatMap(({ budget }) => budget ?? [])
  if (budgets.length === 0) return null
  const sum = budgets.reduce((all, budget) => all + budget, 0)
  return (
    <p className="mx-1 mt-3 text-sm text-muted-foreground">
      Budgets add up to {write(sum)}.
      {monthlyBudget !== null && ` Your monthly budget is ${write(monthlyBudget)}.`}
    </p>
  )
}
