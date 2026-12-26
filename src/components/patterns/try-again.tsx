import { Button } from "@/components/ui/button"

interface TryAgainProps {
  why: string
  onRetry: () => void
}

/** Stands where something could not be read, and never beside an older answer. */
export function TryAgain({ why, onRetry }: TryAgainProps) {
  return (
    <div className="py-4">
      <p role="alert">{why}</p>
      <Button className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}
