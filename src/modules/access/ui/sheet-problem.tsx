/** Always there, so that a screen reader notices what comes into it. */
export function SheetProblem({ children }: { children: string | undefined }) {
  return (
    <p role="alert" className="min-h-5.5 py-2 text-sm font-semibold text-destructive">
      {children}
    </p>
  )
}
