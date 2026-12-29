"use client"

import { type ReactNode, useEffect, useRef } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"

interface SheetFormProps {
  /** Says what happens, such as "Add account". */
  save: string
  /** Called on every try. What is wrong is then shown by the fields. */
  onSave: () => void
  /** What is filled in was sent, and stays as it is until its answer is known. */
  isHeld?: boolean
  children: ReactNode
  /** After the button that saves: what takes the thing away, and sheets on top of this one. */
  below?: ReactNode
}

/** The frame of every form in a sheet: its fields, one button that saves, and what is below that. */
export function SheetForm({ save, onSave, isHeld = false, children, below }: SheetFormProps) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Whoever saved from a field would be nowhere, as the fields cannot be reached now.
    if (isHeld) button.current?.focus({ preventScroll: true })
  }, [isHeld])
  return (
    <>
      <form
        noValidate
        // One column that is as wide as the sheet, whatever scrolls sideways in it.
        className="grid grid-cols-1 gap-4"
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
        <div className="grid grid-cols-1 gap-4" inert={isHeld}>
          {children}
        </div>
        <Button ref={button} type="submit" size="wide" className="mt-1">
          {save}
        </Button>
      </form>
      {below !== undefined && (
        <div className="mt-2.5 grid gap-2.5" inert={isHeld}>
          {below}
        </div>
      )}
    </>
  )
}
