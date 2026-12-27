"use client"

import { Choices } from "@/components/ui/choices"
import { Icon, type IconName } from "./icon"

interface ChoiceRowProps<Value extends string> {
  /** `null` until something is chosen. */
  value: Value | null
  onChange: (value: Value) => void
  options: readonly { value: Value; label: string; icon?: IconName }[]
  label: string
}

/** Two to four short choices, all in sight. With large text they take a second line. */
export function ChoiceRow<Value extends string>(props: ChoiceRowProps<Value>) {
  return (
    <Choices
      {...props}
      className="edge flex flex-wrap rounded-md bg-secondary p-1"
      optionClassName="flex min-h-11 min-w-fit flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-3.25 text-sm font-semibold whitespace-nowrap data-checked:bg-raised data-checked:shadow-raised data-checked:edge"
    >
      {({ icon, label }, id) => (
        <>
          {icon && <Icon name={icon} className="size-4.5" />}
          <span id={id}>{label}</span>
        </>
      )}
    </Choices>
  )
}
