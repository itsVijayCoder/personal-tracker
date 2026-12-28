"use client"

import { createToastManager, Toaster, type ToastLink } from "@/components/ui/toast"

const toasts = createToastManager()

/** Stands once in the app. */
export function UndoToast() {
  return <Toaster toastManager={toasts} />
}

interface Said {
  message: string
  /** What can be done about it. Works once, however often it is pressed. */
  action: { label: string; run: () => void } | null
  /** How long it stays, if not the usual four seconds. */
  timeout?: number
  data?: { link?: ToastLink }
}

/** Whether what is shown now is only good news. */
let isUndo = false

/**
 * A second one takes the place of the first. What it does not name stays as it was in the first, so
 * the time and the link are always named.
 */
function say({ message, action, timeout = 4000, data = {} }: Said): void {
  let done = false
  toasts.add({
    timeout,
    data,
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

/**
 * Says what changed, for four seconds. Without `onUndo` there is nothing to take back. With a link
 * it stays for ten, as there is something to read and to choose.
 */
export const showUndo = ({
  message,
  onUndo,
  link,
}: {
  message: string
  onUndo: (() => void) | null
  link?: ToastLink
}) => {
  isUndo = true
  say({
    message,
    action: onUndo && { label: "Undo", run: onUndo },
    ...(link && { data: { link }, timeout: 10_000 }),
  })
}

/** Says why something was not saved, for ten seconds, as nobody expects it. */
export const showRefusal = ({
  message,
  onRetry,
}: {
  message: string
  onRetry: (() => void) | null
}) => {
  isUndo = false
  say({ message, action: onRetry && { label: "Try again", run: onRetry }, timeout: 10_000 })
}

export const hideToast = (): void => {
  toasts.close("undo")
}

/** Makes room for something new. A refusal stays, as nobody would know of it otherwise. */
export const hideUndo = (): void => {
  if (isUndo) hideToast()
}
