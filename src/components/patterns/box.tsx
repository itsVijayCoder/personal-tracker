import type { ReactNode } from "react"

/** Groups what belongs together, with a line between one part and the next. */
export function Box({ children }: { children: ReactNode }) {
  return (
    <div className="edge divide-y divide-border rounded-2xl bg-card px-4 py-0.5 shadow-box">
      {children}
    </div>
  )
}
