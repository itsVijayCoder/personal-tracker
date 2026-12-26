"use client"

import type { ReactNode } from "react"
import { FormField } from "@/components/patterns/form-field"
import { IconGrid } from "@/components/patterns/icon-grid"
import { Input } from "@/components/ui/input"
import { type ListIcon, listIcons } from "../domain"

interface Named {
  name: string
  icon: ListIcon
}

interface NameAndIconProps {
  draft: Named
  onChange: (part: Partial<Named>) => void
  /** A name that one could have. */
  example: string
  /** What is wrong with the name. */
  problem: string | undefined
  /** What stands between the two. */
  children: ReactNode
}

/** What a type and a category are both asked. */
export function NameAndIcon({ draft, onChange, example, problem, children }: NameAndIconProps) {
  return (
    <>
      <FormField label="Name" {...(problem !== undefined && { error: problem })}>
        <Input
          autoComplete="off"
          placeholder={example}
          value={draft.name}
          onValueChange={(name) => {
            onChange({ name })
          }}
        />
      </FormField>
      {children}
      <FormField label="Icon">
        <IconGrid
          label="Icon"
          value={draft.icon}
          onChange={(icon) => {
            onChange({ icon })
          }}
          icons={listIcons}
        />
      </FormField>
    </>
  )
}
