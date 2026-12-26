"use client"

import { useState } from "react"
import { ChoiceList } from "@/components/patterns/choice-list"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import { newId } from "@/shared/id"
import {
  behaviourOf,
  behaviours,
  type ListedType,
  type MoneyLists,
  type TypeInput,
  typeInput,
  typeProblems,
  usesOfType,
} from "../domain"
import { NameAndIcon } from "./name-and-icon"
import { useRemoveType, useSaveType } from "./use-list-changes"
import { useListsOfForm } from "./use-lists"

interface TypeSheetProps {
  sheet: Sheet<ListedType | null>
  onSaved?: (type: TypeInput) => void
}

/** Adds a type of account when it is about nothing yet, and changes one otherwise. */
export function TypeSheet({ sheet, onSaved }: TypeSheetProps) {
  const { about: type, times, open, onOpenChange } = sheet
  const lists = useListsOfForm()
  return (
    <ResponsiveSheet
      open={open && lists !== undefined}
      onOpenChange={onOpenChange}
      title={type == null ? "New account type" : "Edit account type"}
    >
      {type !== undefined && lists !== undefined && (
        <TypeForm
          key={times}
          type={type}
          lists={lists}
          onDone={() => {
            onOpenChange(false)
          }}
          {...(onSaved && { onSaved })}
        />
      )}
    </ResponsiveSheet>
  )
}

interface TypeFormProps {
  type: ListedType | null
  lists: MoneyLists
  onDone: () => void
  onSaved?: (type: TypeInput) => void
}

function TypeForm({ type, lists, onDone, onSaved }: TypeFormProps) {
  const [draft, setDraft] = useState<TypeInput>(() => {
    if (type === null) {
      return { id: newId(), version: 0, name: "", icon: "wallet", behaviour: behaviours[0].id }
    }
    const { id, version, name, icon, behaviour } = type
    return { id, version, name, icon, behaviour }
  })
  const [tried, setTried] = useState(false)
  const save = useSaveType()
  const remove = useRemoveType()

  const read = typeInput.safeParse(draft)
  const problems = {
    ...(read.error && { name: read.error.issues[0]?.message }),
    ...typeProblems(draft, lists),
  }
  const isUsed = type !== null && usesOfType(lists, type.id) > 0
  const change = (part: Partial<TypeInput>) => {
    setDraft((now) => ({ ...now, ...part }))
  }
  return (
    <SheetForm
      save={type === null ? "Add type" : "Save changes"}
      onSave={() => {
        setTried(true)
        if (!read.success || Object.keys(problems).length > 0) return
        save(read.data)
        onSaved?.(read.data)
        onDone()
      }}
      below={
        type !== null &&
        !isUsed && (
          <Button
            variant="destructive"
            size="wide"
            onClick={() => {
              remove({ id: type.id, version: type.version })
              onDone()
            }}
          >
            Delete this type
          </Button>
        )
      }
    >
      <NameAndIcon
        draft={draft}
        onChange={change}
        example="Meal card"
        problem={tried ? problems.name : undefined}
      >
        {isUsed ? (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold">How it behaves</h3>
            <p className="text-muted-foreground">
              {behaviourOf(type.behaviour).title}. This cannot change while accounts use it.
            </p>
          </div>
        ) : (
          <FormField label="How it behaves">
            <ChoiceList
              label="How it behaves"
              value={draft.behaviour}
              onChange={(behaviour) => {
                change({ behaviour })
              }}
              options={behaviours.map(({ id, title, result }) => ({
                value: id,
                label: title,
                note: result,
              }))}
            />
          </FormField>
        )}
      </NameAndIcon>
    </SheetForm>
  )
}
