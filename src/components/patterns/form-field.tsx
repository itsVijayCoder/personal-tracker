"use client"

import { Field } from "@base-ui/react/field"
import type { ReactNode } from "react"

interface FormFieldProps {
  label: string
  note?: ReactNode
  /** What is wrong, and how to put it right. */
  error?: string
  /** One control. It gets its name, its note and its error from here. */
  children: ReactNode
}

/** One question of a form. */
export function FormField({ label, note, error, children }: FormFieldProps) {
  return (
    <Field.Root invalid={error !== undefined}>
      <Field.Label className="mb-1.5 block text-sm font-semibold">{label}</Field.Label>
      {children}
      {note !== undefined && (
        <Field.Description className="mt-1.5 text-xs text-muted-foreground">
          {note}
        </Field.Description>
      )}
      <FieldAlert>{error}</FieldAlert>
    </Field.Root>
  )
}

/** What is wrong with the field around it. Always there, so that a screen reader notices what comes into it. */
export const FieldAlert = ({ children }: { children: string | undefined }) => (
  <div role="alert" className="text-sm font-semibold text-destructive">
    {children !== undefined && (
      <Field.Error match className="mt-1.5">
        {children}
      </Field.Error>
    )}
  </div>
)
