"use client"

import { Button } from "@/components/ui/button"

interface PutBackProps {
  /** What happened to the one of the same name, such as "You closed Old card." */
  what: string
  onShow: () => void
}

/** Offered beside a name that something put away has too, so that it does not come twice. */
export function PutBack({ what, onShow }: PutBackProps) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm">{what}</p>
      <Button variant="secondary" size="pill" onClick={onShow}>
        Show it again
      </Button>
    </div>
  )
}
