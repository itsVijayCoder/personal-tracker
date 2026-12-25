import type { ReactNode } from "react"
import { Box } from "@/components/patterns/box"

/** Stands on a page until a milestone fills it. */
export function ComingHere({ children }: { children: ReactNode }) {
  return (
    <Box>
      <p className="py-3 font-medium">Coming here</p>
      <p className="py-3 text-muted-foreground">{children}</p>
    </Box>
  )
}
