"use client"

import { QueryClientProvider } from "@tanstack/react-query"
import { type ReactNode, useState } from "react"
import { makeQueryClient } from "@/client/query-client"
import { AccessGate } from "@/modules/access/ui"

/** Holds what the server has said, and shows the page for as long as the app is unlocked. */
export function Data({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={client}>
      <AccessGate>{children}</AccessGate>
    </QueryClientProvider>
  )
}
