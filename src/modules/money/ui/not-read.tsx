"use client"

import type { ReactNode } from "react"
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

/**
 * A form that rests on some answers. Out of sight it keeps what is typed, and shows nothing old as
 * if it was right.
 */
export const WhileRead = ({
  answers,
  children,
}: {
  answers: readonly Answer<object>[]
  children: ReactNode
}) => {
  const isThere = answers.every((answer) => answer.is === "there")
  return (
    <>
      {!isThere && <NotRead answers={answers} />}
      <div hidden={!isThere}>{children}</div>
    </>
  )
}
