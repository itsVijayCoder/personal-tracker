"use client"

import { useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { AppShell } from "@/components/patterns/app-shell"
import { lockNow } from "@/modules/access/ui"
import { places } from "../places"

/** The navigation around every place. */
export function Shell({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  return (
    <AppShell
      places={places}
      add={
        <p className="text-muted-foreground">
          Expenses, income, transfers, weight, ideas and documents will be added here.
        </p>
      }
      onLock={() => {
        lockNow(client)
      }}
    >
      {children}
    </AppShell>
  )
}
