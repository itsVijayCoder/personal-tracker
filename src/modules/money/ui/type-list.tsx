"use client"

import { ListEditor } from "@/components/patterns/list-editor"
import { RowMark } from "@/components/patterns/list-row"
import { useSheet } from "@/components/patterns/use-sheet"
import { behaviours, type ListedType, type MoneyLists, usesOfType } from "../domain"
import { TypeSheet } from "./later"
import { useReorder } from "./use-list-changes"
import { WithLists } from "./with-lists"

const groups = behaviours.map(({ id, title, result }) => ({
  title,
  note: `${result}.`,
  holds: ({ behaviour }: ListedType) => behaviour === id,
}))

function usedBy(lists: MoneyLists, typeId: string): string {
  const open = usesOfType({ accounts: lists.accounts.filter(({ closed }) => !closed) }, typeId)
  if (open > 0) return open === 1 ? "1 account" : `${open} accounts`
  return usesOfType(lists, typeId) > 0 ? "Only closed accounts" : "Not used"
}

/** The types of account, each under what it does for safe to spend. */
export function TypeList() {
  const sheet = useSheet<ListedType | null>()
  const reorder = useReorder()
  return (
    <>
      <WithLists>
        {(lists) => (
          <ListEditor
            items={lists.types}
            groups={groups}
            row={({ id, icon }) => ({ lead: <RowMark name={icon} />, note: usedBy(lists, id) })}
            onAdd={() => {
              sheet.show(null)
            }}
            onEdit={sheet.show}
            onReorder={(ids) => {
              reorder({ list: "types", ids: [...ids] })
            }}
            addLabel="New type"
            empty="No types yet. Add the one of your main account first."
          />
        )}
      </WithLists>
      <TypeSheet sheet={sheet} />
    </>
  )
}
