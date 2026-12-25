"use client"

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"

/** Drawn 24 wide, answers to 44. What is in it is the tick. */
export function Checkbox({ children, ...props }: Omit<CheckboxPrimitive.Root.Props, "className">) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className="relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-[7px] border-2 border-current after:absolute after:-inset-2.5 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
      {...props}
    >
      <CheckboxPrimitive.Indicator>{children}</CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
