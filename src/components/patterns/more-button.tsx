"use client"

import { createContext, use } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "./icon"

/** Opens what More holds. The shell around the page gives it. */
export const OpenMore = createContext<(() => void) | undefined>(undefined)

/** More, at the top right of every page of a phone. A desktop has its places at its side. */
export function MoreButton({ variant = "secondary" }: { variant?: "secondary" | "glass" }) {
  const openMore = use(OpenMore)
  if (openMore === undefined) return null
  return (
    <Button
      variant={variant}
      size="icon"
      aria-label="More"
      onClick={openMore}
      className="wide:hidden"
    >
      <Icon name="menu" />
    </Button>
  )
}
