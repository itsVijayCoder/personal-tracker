"use client"

import { openEntry } from "@/client/stores/entry"
import { QuickActions } from "@/components/patterns/quick-actions"
import { kinds } from "./kinds"

/** The money screen, already set to a kind. */
export function EntryButtons() {
  return (
    <QuickActions
      label="Add"
      actions={kinds.map(({ value, label, icon }) => ({
        icon,
        label,
        onPress: () => {
          openEntry(value)
        },
      }))}
    />
  )
}
