"use client"

import { Field } from "@base-ui/react/field"
import type { ReactNode } from "react"
import { Icon } from "./icon"
import { ListRow } from "./list-row"

interface OpensMore {
  lead?: ReactNode
  /** The current choice, so that most questions are answered without opening it. */
  value?: ReactNode
  onPress?: () => void
  href?: string
  tone?: "plain" | "off"
  control?: never
}
interface HasControl {
  /** A switch, or a ChoiceRow. It gets its name from the title. */
  control: ReactNode
  value?: never
}
type SettingRowProps = { title: string; note?: ReactNode } & (OpensMore | HasControl)

/** One setting: a control that answers at once, or its value and a way to change it. */
export function SettingRow({ title, note, control, value, ...row }: SettingRowProps) {
  if (control === undefined) {
    return (
      <ListRow
        {...row}
        title={title}
        note={note}
        value={
          <span className="flex items-center gap-3 font-normal text-muted-foreground">
            {value}
            <Icon name="forward" className="size-4.5" />
          </span>
        }
      />
    )
  }
  return (
    <Field.Root className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5">
      <span className="min-w-24 flex-1">
        <Field.Label className="block font-medium">{title}</Field.Label>
        {note !== undefined && (
          <Field.Description className="text-xs text-muted-foreground">{note}</Field.Description>
        )}
      </span>
      {control}
    </Field.Root>
  )
}
