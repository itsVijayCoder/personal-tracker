"use client"

import type { ReactNode } from "react"
import { Box } from "@/components/patterns/box"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { TryAgain } from "@/components/patterns/try-again"
import type { MoneyLists } from "../domain"
import { useLists } from "./use-lists"

/** Draws a page of lists once they are there, and says so while they are not. */
export function WithLists({ children }: { children: (lists: MoneyLists) => ReactNode }) {
  const lists = useLists()
  if (lists.is === "loading") return <RowsLoading />
  if (lists.is === "failed") {
    return (
      <Box>
        <TryAgain why={lists.why} onRetry={lists.retry} />
      </Box>
    )
  }
  return children(lists.data)
}
