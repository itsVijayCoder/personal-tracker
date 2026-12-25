"use client"

import { createToastManager, Toaster } from "@/components/ui/toast"

const toasts = createToastManager()

/** Stands once in the app. */
export function UndoToast() {
  return <Toaster toastManager={toasts} timeout={4000} />
}

/** Says what changed, for four seconds. A second one takes the place of the first. */
export function showUndo({ message, onUndo }: { message: string; onUndo: () => void }): void {
  let undone = false
  const id = toasts.add({
    id: "undo",
    title: message,
    actionProps: {
      children: "Undo",
      onClick: () => {
        if (undone) return
        undone = true
        toasts.close(id)
        onUndo()
      },
    },
  })
}
