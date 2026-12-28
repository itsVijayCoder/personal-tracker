"use client"

import { useEffect } from "react"
import { type Notice, useNotice } from "@/client/stores/notice"
import { hideToast, showRefusal, showUndo, UndoToast } from "@/components/patterns/undo-toast"

function say(notice: Notice | null): void {
  if (notice === null) hideToast()
  else if (notice.kind === "stored") showUndo(notice)
  else showRefusal(notice)
}

/** Says at the bottom of the screen what a change came to. */
export function Notices() {
  useEffect(() => {
    // It is loaded after the page, so something may have been said already.
    say(useNotice.getState().notice)
    return useNotice.subscribe(({ notice }) => {
      say(notice)
    })
  }, [])
  return <UndoToast />
}
