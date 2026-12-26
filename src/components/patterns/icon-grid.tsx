"use client"

import { Choices } from "@/components/ui/choices"
import { Icon, type IconName } from "./icon"

interface IconGridProps<Name extends IconName> {
  value: Name
  onChange: (value: Name) => void
  icons: readonly Name[]
  label: string
}

/** One icon of many, for something the owner names. A screen reader hears a word for each. */
export function IconGrid<Name extends IconName>({ icons, ...props }: IconGridProps<Name>) {
  return (
    <Choices
      {...props}
      options={icons.map((value) => ({ value }))}
      className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5"
      optionClassName="press edge grid min-h-11 cursor-pointer place-items-center rounded-sm bg-secondary data-checked:bg-primary data-checked:text-primary-foreground"
    >
      {({ value }, id) => (
        <>
          <Icon name={value} className="size-5" />
          <span id={id} className="sr-only">
            {value.charAt(0).toUpperCase() + value.slice(1)}
          </span>
        </>
      )}
    </Choices>
  )
}
