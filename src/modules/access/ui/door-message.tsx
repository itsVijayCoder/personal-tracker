/** Always there, so that a screen reader notices what comes into it. */
export function DoorMessage({ children }: { children: string | undefined }) {
  return (
    <p role="alert" className="min-h-5.5 text-center text-sm font-semibold text-wrong-on-sky">
      {children}
    </p>
  )
}
