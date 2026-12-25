import type { ReactNode } from "react"

/** Two choices side by side. With large text there is no room for that, so they stand in a stack. */
export function ButtonPair({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2.5">
      {children}
    </div>
  )
}
