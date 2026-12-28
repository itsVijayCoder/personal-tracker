import { cn } from "cn"
import type { ReactNode } from "react"

interface ButtonPairProps {
  children: ReactNode
  /** For three of them, with short names. */
  isThree?: boolean
}

/** Two choices side by side. With large text there is no room for that, so they stand in a stack. */
export function ButtonPair({ children, isThree = false }: ButtonPairProps) {
  return (
    <div
      className={cn(
        "grid",
        isThree
          ? "grid-cols-[repeat(auto-fit,minmax(min(100%,6.25rem),1fr))] gap-2 *:px-2"
          : "grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2.5",
      )}
    >
      {children}
    </div>
  )
}
