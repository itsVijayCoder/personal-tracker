"use client"

import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"

interface SheetFormProps {
  /** Says what happens, such as "Add account". */
  save: string
  /** Called on every try. What is wrong is then shown by the fields. */
  onSave: () => void
  children: ReactNode
  /** After the button that saves: what takes the thing away, and sheets on top of this one. */
  below?: ReactNode
}

/** The frame of every form in a sheet: its fields, one button that saves, and what is below that. */
export function SheetForm({ save, onSave, children, below }: SheetFormProps) {
  return (
    <>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          flushSync(onSave)
          form
            .querySelector<HTMLElement>(
              "[data-invalid] :is(input:not([aria-hidden]), [tabindex='0'])",
            )
            ?.focus()
        }}
      >
        {children}
        <Button type="submit" size="wide" className="mt-1">
          {save}
        </Button>
      </form>
      {below !== undefined && <div className="mt-2.5 grid gap-2.5">{below}</div>}
    </>
  )
}
