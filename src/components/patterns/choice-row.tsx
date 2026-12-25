"use client"

import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { useId } from "react"
import { Icon, type IconName } from "./icon"

interface ChoiceRowProps<Value extends string> {
  value: Value
  onChange: (value: Value) => void
  options: readonly { value: Value; label: string; icon?: IconName }[]
  label: string
}

/** Two to four short choices, all in sight. With large text they take a second line. */
export function ChoiceRow<Value extends string>({
  value,
  onChange,
  options,
  label,
}: ChoiceRowProps<Value>) {
  const id = useId()
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={onChange}
      className="edge flex flex-wrap rounded-md bg-secondary p-1"
    >
      {options.map((option, index) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          // In a row or a field, each choice would otherwise be read out as the name of the question.
          aria-labelledby={`${id}-${index}`}
          className="flex min-h-11 min-w-fit flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-3.25 text-sm font-semibold whitespace-nowrap data-checked:bg-raised data-checked:shadow-raised data-checked:edge"
        >
          {option.icon && <Icon name={option.icon} className="size-4.5" />}
          <span id={`${id}-${index}`}>{option.label}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
