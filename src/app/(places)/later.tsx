"use client"

import dynamic from "next/dynamic"

/* A page is there and can be used before these are, so their scripts are not part of its first load. */

export const LaterUndoToast = dynamic(
  () => import("@/components/patterns/undo-toast").then((file) => file.UndoToast),
  { ssr: false },
)

export const LaterAppStatus = dynamic(() => import("./app-status").then((file) => file.AppStatus), {
  ssr: false,
  loading: () => <p>Asking the app…</p>,
})
