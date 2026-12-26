"use client"

import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { type ReactNode, useId } from "react"

interface ChoicesProps<Value extends string, Option extends { value: Value }> {
  label: string
  /** `null` until something is chosen. */
  value: Value | null
  onChange: (value: Value) => void
  options: readonly Option[]
  className: string
  optionClassName: string | ((option: Option) => string)
  /** What one choice shows. The element with this id is its name. */
  children: (option: Option, nameId: string) => ReactNode
}

/** One choice of a few, all in sight. The arrow keys move between them. */
export function Choices<Value extends string, Option extends { value: Value }>({
  label,
  value,
  onChange,
  options,
  className,
  optionClassName,
  children,
}: ChoicesProps<Value, Option>) {
  const id = useId()
  return (
    <RadioGroup<Value | null>
      aria-label={label}
      value={value}
      onValueChange={(chosen) => {
        if (chosen !== null) onChange(chosen)
      }}
      className={className}
    >
      {options.map((option, index) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          // In a row or a field, each choice would otherwise be read out as the name of the question.
          aria-labelledby={`${id}-${index}`}
          className={
            typeof optionClassName === "string" ? optionClassName : optionClassName(option)
          }
        >
          {children(option, `${id}-${index}`)}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
