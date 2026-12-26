"use client"

import type { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"
import { Input } from "@/components/ui/input"
import { Icon, type IconName } from "./icon"

interface LineInputProps extends Omit<InputPrimitive.Props, "className"> {
  icon: IconName
  /** What it is called, and what stands in it while it is empty. */
  label: string
  placeholder: string
}

/** A field without a box, for something that may stay empty. */
export function LineInput({ icon, label, ...props }: LineInputProps) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-muted-foreground focus-within:shadow-[0_1.5px_var(--ring)]">
      <Icon name={icon} className="size-4.25 shrink-0" />
      <Input
        aria-label={label}
        autoComplete="off"
        className={cn(
          "min-h-11 rounded-none bg-transparent p-0 text-[1rem] text-foreground",
          // The line below shows the focus. Forced colours take it away, so there the outline stays.
          "not-forced-colors:outline-none",
        )}
        {...props}
      />
    </label>
  )
}
