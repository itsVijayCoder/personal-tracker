"use client"

import dynamic from "next/dynamic"

/** After the page, as every sheet. Asked for before that, it opens when it is there. */
export const EntryScreen = dynamic(
  () => import("./entry-screen").then((file) => file.EntryScreen),
  { ssr: false },
)
