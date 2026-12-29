"use client"

import type { Answer } from "@/client/use-answer"
import { RowShapes } from "@/components/patterns/rows-loading"
import { TryAgain } from "@/components/patterns/try-again"

/** In a sheet: what a form needs is on its way, or could not be read. */
export function NotRead({ answers }: { answers: readonly Answer<object>[] }) {
  const failed = answers.filter((answer) => answer.is === "failed")
  const [first] = failed
  return first === undefined ? (
    <RowShapes />
  ) : (
    <TryAgain
      why={first.why}
      onRetry={() => {
        for (const { retry } of failed) retry()
      }}
    />
  )
}
