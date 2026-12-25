"use client"

import { createToastManager, Toaster } from "@/components/ui/toast"

const toasts = createToastManager()

/** Stands once in the app. */
export function UndoToast() {
  return <Toaster toastManager={toasts} timeout={4000} />
}

interface Said {
  message: string
  /** What can be done about it. Works once, however often it is pressed. */
  action: { label: string; run: () => void } | null
  /** How long it stays, if not the usual four seconds. */
  timeout?: number
}

/** A second one takes the place of the first. */
function say({ message, action, ...stays }: Said): void {
  let done = false
  toasts.add({
    ...stays,
    id: "undo",
    title: message,
    actionProps: action
      ? {
          children: action.label,
          onClick: () => {
            if (done) return
            done = true
            hideToast()
            action.run()
          },
        }
      : undefined,
  })
}

/** Says what changed, for four seconds. Without `onUndo` there is nothing to take back. */
export const showUndo = ({ message, onUndo }: { message: string; onUndo: (() => void) | null }) => {
  say({ message, action: onUndo && { label: "Undo", run: onUndo } })
}

/** Says why something was not saved, for ten seconds, as nobody expects it. */
export const showRefusal = ({
  message,
  onRetry,
}: {
  message: string
  onRetry: (() => void) | null
}) => {
  say({ message, action: onRetry && { label: "Try again", run: onRetry }, timeout: 10_000 })
}

export const hideToast = (): void => {
  toasts.close("undo")
}
