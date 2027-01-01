"use client"

import { useQueryClient } from "@tanstack/react-query"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { openEntry } from "@/client/stores/entry"
import { AppShell } from "@/components/patterns/app-shell"
import { lockNow } from "@/modules/access/ui"
import { EntryScreen } from "@/modules/entry/ui"
import { AskingGoals } from "@/modules/money/ui"
import { useHideAmounts } from "@/modules/settings/ui"
import { places } from "../places"

/** The navigation around every place, and what opens from it. */
export function Shell({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const hide = useHideAmounts()
  const path = usePathname()
  return (
    <>
      <AppShell
        places={places}
        onAdd={() => {
          openEntry(path === "/money/income" ? "in" : "out")
        }}
        onLock={() => {
          lockNow(client)
        }}
        onHide={hide}
      >
        {children}
      </AppShell>
      <AskingGoals />
      <EntryScreen />
    </>
  )
}
