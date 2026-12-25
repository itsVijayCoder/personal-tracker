"use client"

import { QueryClientProvider } from "@tanstack/react-query"
import { type ReactNode, useState } from "react"
import { makeQueryClient } from "@/client/query-client"

/** Holds what the server has said, for as long as the app is open and unlocked. */
export function Data({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient)
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
