"use client"

import { useState } from "react"

/** A sheet of a page, and what it is about. */
export interface Sheet<About> {
  /** Stays while the sheet goes away. */
  about: About | undefined
  /** Another one each time it opens, for a form that has to start again. */
  times: number
  open: boolean
  onOpenChange: (open: boolean) => void
  show: (about: About) => void
}

export function useSheet<About>(): Sheet<About> {
  const [now, setNow] = useState<Pick<Sheet<About>, "about" | "times" | "open">>({
    about: undefined,
    times: 0,
    open: false,
  })
  return {
    ...now,
    onOpenChange: (open) => {
      setNow((before) => ({ ...before, open }))
    },
    show: (about) => {
      setNow(({ times }) => ({ about, times: times + 1, open: true }))
    },
  }
}
