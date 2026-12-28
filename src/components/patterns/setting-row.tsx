"use client"

import { Field } from "@base-ui/react/field"
import { cn } from "cn"
import type { ReactNode } from "react"
import { FieldAlert } from "./form-field"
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
  wide?: never
  error?: never
}
interface HasControl {
  /** A switch, or a ChoiceRow. It gets its name from the title. */
  control: ReactNode
  /** The control has a line of its own below the title. */
  wide?: boolean
  /** What is wrong, and how to put it right. Undefined where that can happen and has not. */
  error?: string | undefined
  value?: never
}
type SettingRowProps = { title: string; note?: ReactNode } & (OpensMore | HasControl)

/** One setting: a control that answers at once, or its value and a way to change it. */
export function SettingRow({ title, note, control, wide, value, error, ...row }: SettingRowProps) {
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
    <Field.Root
      data-slot="setting"
      invalid={error !== undefined}
      className={cn(
        "flex min-h-14 flex-wrap items-center gap-x-3",
        wide === true ? "gap-y-2 pt-3 pb-3.5" : "gap-y-1.5 py-1.5",
      )}
    >
      <span className="min-w-24 flex-1">
        <Field.Label className="block font-medium">{title}</Field.Label>
        {note !== undefined && (
          <Field.Description className="text-xs text-muted-foreground">{note}</Field.Description>
        )}
      </span>
      {wide === true ? <div className="basis-full">{control}</div> : control}
      {/* On a line of its own, and with nothing to say it takes no room. */}
      <div className={error === undefined ? "absolute" : "basis-full"}>
        <FieldAlert>{error}</FieldAlert>
      </div>
    </Field.Root>
  )
}
