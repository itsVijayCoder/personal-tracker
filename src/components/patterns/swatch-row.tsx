"use client"

import { cn } from "cn"
import { Choices } from "@/components/ui/choices"

interface SwatchRowProps<Value extends string> {
  /** What is chosen by its colour. */
  of: "sky" | "buttons"
  value: Value
  onChange: (value: Value) => void
  options: readonly { value: Value; label: string }[]
  label: string
}

/** A few colours of the app, each as itself with its name below. */
export function SwatchRow<Value extends string>({ of, ...props }: SwatchRowProps<Value>) {
  return (
    <Choices
      {...props}
      className="grid grid-cols-4 gap-2"
      optionClassName="group grid min-w-0 cursor-pointer gap-1.5 rounded-md p-0.75 pb-1.5 text-center text-xs font-semibold"
    >
      {({ value, label }, id) => (
        <>
          <span
            aria-hidden
            data-slot="swatch"
            // The tokens answer to it here as they do on <html>.
            {...{ [`data-${of}`]: value }}
            className={cn(
              "mark h-11.5 rounded-sm border border-border ring-foreground ring-offset-2 ring-offset-card group-data-checked:ring-2",
              of === "sky" ? "sky" : "bg-primary",
            )}
          />
          <span id={id} className="wrap-anywhere">
            {label}
          </span>
        </>
      )}
    </Choices>
  )
}
