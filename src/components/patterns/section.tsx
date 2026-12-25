import { type ReactNode, useId } from "react"

interface SectionProps {
  title: string
  /** At the end of the title: a small button, or a few words. */
  action?: ReactNode
  children: ReactNode
}

/** A part of a page, with its title. */
export function Section({ title, action, children }: SectionProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mt-6">
      <div className="mb-1 flex min-h-9 flex-wrap items-center justify-between gap-x-3">
        <h2 id={id} className="text-lg font-bold tracking-tight">
          {title}
        </h2>
        {action !== undefined && <div className="text-sm text-muted-foreground">{action}</div>}
      </div>
      {children}
    </section>
  )
}
