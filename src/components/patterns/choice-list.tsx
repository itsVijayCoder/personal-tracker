"use client"

import { Choices } from "@/components/ui/choices"
import { Icon } from "./icon"

interface ChoiceListProps<Value extends string> {
  label: string
  value: Value | null
  onChange: (value: Value) => void
  /** The note says what choosing it leads to. */
  options: readonly { value: Value; label: string; note: string }[]
}

/** A few choices that need a sentence each. */
export function ChoiceList<Value extends string>(props: ChoiceListProps<Value>) {
  return (
    <Choices
      {...props}
      className="grid gap-2"
      optionClassName="press edge group/choice relative cursor-pointer rounded-xl bg-secondary py-4 pr-13 pl-4 text-left data-checked:bg-transparent data-checked:inset-ring-2 data-checked:inset-ring-foreground"
    >
      {({ label, note }, id) => (
        <>
          <span id={id}>
            <span className="block font-semibold">{label}</span>{" "}
            <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>
          </span>
          <Icon
            name="check"
            className="absolute top-1/2 right-4 size-5 -translate-y-1/2 opacity-0 group-data-checked/choice:opacity-100"
          />
        </>
      )}
    </Choices>
  )
}
