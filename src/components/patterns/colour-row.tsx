"use client"

import { cn } from "cn"
import { Choices } from "@/components/ui/choices"
import { type Colour, colours } from "./colours"
import { Icon } from "./icon"

interface ColourRowProps {
  value: Colour
  onChange: (value: Colour) => void
  label: string
}

const options = (Object.keys(colours) as Colour[]).map((value) => ({ value }))

/** The colour of an account. The chosen one also has a tick and a ring. */
export function ColourRow(props: ColourRowProps) {
  return (
    <Choices
      {...props}
      options={options}
      className="grid grid-cols-4 gap-2.25"
      optionClassName={({ value }) =>
        cn(
          "press edge grid min-h-11 cursor-pointer place-items-center rounded-sm text-on-account ring-foreground ring-offset-2 ring-offset-card data-checked:ring-2",
          colours[value],
        )
      }
    >
      {({ value }, id) => (
        <>
          {value === props.value && <Icon name="check" className="size-5" />}
          <span id={id} className="sr-only">
            {value.charAt(0).toUpperCase() + value.slice(1)}
          </span>
        </>
      )}
    </Choices>
  )
}
