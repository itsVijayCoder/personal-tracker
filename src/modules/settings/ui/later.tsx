"use client"

import dynamic from "next/dynamic"

/* Hardly ever needed, so it is not part of what the page loads first. */

export const InstallSheet = dynamic(
  () => import("./install-sheet").then((file) => file.InstallSheet),
  { ssr: false },
)
