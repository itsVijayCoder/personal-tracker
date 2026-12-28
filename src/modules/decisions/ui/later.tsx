"use client"

import dynamic from "next/dynamic"

/** Opened by hand, so it is not part of what the page loads. */
export const StatementSheet = dynamic(
  () => import("./statement-sheet").then((file) => file.StatementSheet),
  { ssr: false },
)
