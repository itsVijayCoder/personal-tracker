"use client"

import { Toast as ToastPrimitive } from "@base-ui/react/toast"
import { cn } from "cn"

/** A page outside the app, opened in a tab of its own. */
export interface ToastLink {
  label: string
  href: string
}
interface ToastData {
  link?: ToastLink
}
export const createToastManager = ToastPrimitive.createToastManager<ToastData>

const action =
  "relative min-h-9 px-1 font-bold outline-offset-0 outline-current after:absolute after:-inset-x-2 after:-inset-y-1"

/** Above the bottom bar on a phone, at the bottom of the middle on a desktop. */
function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager<ToastData>()
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className="fixed right-[calc(12px+var(--safe-right))] bottom-[calc(68px+var(--safe-bottom))] left-[calc(12px+var(--safe-left))] z-30 outline-none wide:right-auto wide:bottom-6.5 wide:left-1/2 wide:w-100 wide:-translate-x-1/2"
    >
      {toasts.map((toast) => (
        <ToastPrimitive.Root
          key={toast.id}
          toast={toast}
          swipeDirection="down"
          data-slot="toast"
          className={cn(
            "edge flex min-h-14 translate-y-(--toast-swipe-movement-y) flex-wrap items-center gap-x-3 rounded-2xl bg-toast px-4.5 py-2 text-sm text-toast-foreground shadow-toast select-none",
            "transition-[translate,scale,opacity] duration-(--time-quick) ease-out data-swiping:duration-0",
            "data-ending-style:pointer-events-none data-ending-style:translate-y-6 data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:translate-y-6 data-starting-style:scale-97 data-starting-style:opacity-0",
          )}
        >
          <ToastPrimitive.Title
            data-slot="toast-title"
            className="min-w-32 flex-1"
            render={<p />}
          />
          {toast.data?.link && (
            <a
              href={toast.data.link.href}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(action, "inline-flex items-center")}
            >
              {toast.data.link.label}
            </a>
          )}
          <ToastPrimitive.Action data-slot="toast-action" className={cn(action, "-mr-1")} />
        </ToastPrimitive.Root>
      ))}
    </ToastPrimitive.Viewport>
  )
}

export function Toaster(props: Omit<ToastPrimitive.Provider.Props, "children">) {
  return (
    <ToastPrimitive.Provider {...props}>
      <ToastPrimitive.Portal>
        <ToastList />
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  )
}
