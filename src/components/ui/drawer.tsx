"use client"

import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { cn } from "cn"

export const Drawer = DrawerPrimitive.Root
export const DrawerClose = DrawerPrimitive.Close

function DrawerOverlay() {
  return (
    <DrawerPrimitive.Backdrop
      forceRender
      data-slot="drawer-overlay"
      // A fixed layer ends above the bar of Safari on iOS, so there it covers the page instead.
      className="mark fixed inset-0 min-h-dvh bg-scrim opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-(--time-sheet) ease-drawer data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 supports-[-webkit-touch-callout:none]:absolute"
    />
  )
}

/**
 * A sheet that stands on the bottom of a phone, on top of its keyboard if that is open. From 900 it
 * is a dialog in the middle. The drawer serves both, so that turning a tablet keeps what was typed.
 */
export function DrawerContent({ className, children, ...props }: DrawerPrimitive.Popup.Props) {
  return (
    <DrawerPrimitive.VirtualKeyboardProvider>
      <DrawerPrimitive.Portal data-slot="drawer-portal" className="relative z-20">
        <DrawerOverlay />
        <DrawerPrimitive.Viewport data-slot="drawer-viewport" className="fixed inset-0">
          <DrawerPrimitive.Popup
            data-slot="drawer-popup"
            className={cn(
              "edge fixed flex flex-col bg-popover text-popover-foreground outline-none data-swiping:duration-0",
              "max-wide:inset-x-0 max-wide:bottom-[var(--drawer-keyboard-inset,0px)] max-wide:max-h-[calc((100%-var(--drawer-keyboard-inset,0px))*0.92)] max-wide:translate-y-(--drawer-swipe-movement-y) max-wide:rounded-t-4xl max-wide:transition-transform max-wide:duration-(--time-sheet) max-wide:ease-drawer max-wide:data-ending-style:translate-y-[calc(100%+2px)] max-wide:data-starting-style:translate-y-[calc(100%+2px)]",
              // More of the same ground below, for when it is pulled up.
              "max-wide:after:absolute max-wide:after:inset-x-0 max-wide:after:top-full max-wide:after:h-10 max-wide:after:bg-popover",
              "wide:top-1/2 wide:left-1/2 wide:max-h-[92%] wide:w-105 wide:-translate-1/2 wide:rounded-3xl wide:transition-[translate,scale,opacity] wide:duration-(--time-dialog) wide:ease-out wide:data-ending-style:-translate-y-[46%] wide:data-ending-style:scale-97 wide:data-ending-style:opacity-0 wide:data-starting-style:-translate-y-[46%] wide:data-starting-style:scale-97 wide:data-starting-style:opacity-0",
              className,
            )}
            {...props}
          >
            <div
              data-slot="drawer-swipe-handle"
              className="mx-auto mt-1 flex h-6 w-24 shrink-0 cursor-grab items-center justify-center wide:hidden"
            >
              <div className="mark h-1.25 w-9.5 rounded-full bg-muted-foreground opacity-45" />
            </div>
            {children}
          </DrawerPrimitive.Popup>
        </DrawerPrimitive.Viewport>
      </DrawerPrimitive.Portal>
    </DrawerPrimitive.VirtualKeyboardProvider>
  )
}

/** The part that scrolls. */
export function DrawerBody({ className, ...props }: DrawerPrimitive.Content.Props) {
  return (
    <DrawerPrimitive.Content
      data-slot="drawer-content"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1.5 pr-[calc(20px+var(--safe-right))] pb-[calc(18px+var(--safe-bottom))] pl-[calc(20px+var(--safe-left))] wide:px-6 wide:pt-5.5 wide:pb-6",
        className,
      )}
      {...props}
    />
  )
}

export function DrawerTitle({ className, ...props }: DrawerPrimitive.Title.Props) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("font-display text-2xl", className)}
      {...props}
    />
  )
}

export function DrawerDescription(props: DrawerPrimitive.Description.Props) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className="mt-1.5 text-muted-foreground"
      {...props}
    />
  )
}
