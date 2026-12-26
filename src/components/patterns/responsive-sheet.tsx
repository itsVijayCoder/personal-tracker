"use client"

import { type ReactNode, useEffect } from "react"
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer"
import { cn } from "cn"
import { hideUndo } from "./undo-toast"

interface ResponsiveSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  /**
   * As high as what is in it. Or `full`: nearly as high as the screen, with room for two columns on a
   * desktop. What is in it then lays itself out (see `pair` in globals.css), and the title is only
   * read out.
   */
  size?: "content" | "full"
  children: ReactNode
}

/** A sheet from below on a phone, a dialog in the middle of a desktop. */
export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  size = "content",
  children,
}: ResponsiveSheetProps) {
  // It would lie over the lowest button of a dialog.
  useEffect(() => {
    if (open) hideUndo()
  }, [open])

  return (
    <Drawer
      open={open}
      onOpenChange={(next, { reason, cancel }) => {
        // A dialog is not pulled away.
        if (reason === "swipe" && isDialog()) cancel()
        else onOpenChange(next)
      }}
    >
      <DrawerContent
        className={cn(
          size === "full" &&
            "max-wide:h-[calc(100%-var(--drawer-keyboard-inset,0px)-var(--safe-top)-8px)] max-wide:max-h-none wide:w-[42.5rem] wide:max-w-[calc(100%-32px)] min-[1101px]:w-[50rem]",
        )}
      >
        {size === "full" ? (
          <DrawerBody className="flex flex-col pt-0 pr-[calc(16px+var(--safe-right))] pb-0 pl-[calc(16px+var(--safe-left))] [container-name:form] max-wide:[container-type:size] wide:[container-type:inline-size] wide:pb-0">
            <DrawerTitle className="sr-only">{title}</DrawerTitle>
            {children}
          </DrawerBody>
        ) : (
          <DrawerBody>
            <DrawerTitle>{title}</DrawerTitle>
            {description !== undefined && <DrawerDescription>{description}</DrawerDescription>}
            <div className="mt-4.5">{children}</div>
          </DrawerBody>
        )}
        <DrawerClose className="absolute top-3 right-[calc(12px+var(--safe-right))] wide:right-3 min-h-11 rounded-md bg-secondary px-4 font-semibold not-focus-visible:sr-only">
          Close
        </DrawerClose>
      </DrawerContent>
    </Drawer>
  )
}

/** The width from tokens.css, where the sheet becomes a dialog. */
const isDialog = () =>
  matchMedia(
    `(width >= ${getComputedStyle(document.documentElement).getPropertyValue("--breakpoint-wide")})`,
  ).matches
