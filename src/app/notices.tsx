"use client"

import { useEffect } from "react"
import { type Notice, useNotice, wordsOf } from "@/client/stores/notice"
import { usePreferences } from "@/components/preferences/preferences"
import {
  hideToast,
  hideUndo,
  showRefusal,
  showUndo,
  UndoToast,
} from "@/components/patterns/undo-toast"

function say(notice: Notice | null): void {
  if (notice === null) hideToast()
  else if (notice.kind === "refused") showRefusal(notice)
  else showUndo({ ...notice, message: wordsOf(notice, usePreferences.getState()) })
}

/** Says at the bottom of the screen what a change came to. */
export function Notices() {
  useEffect(() => {
    // It is loaded after the page, so something may have been said already.
    say(useNotice.getState().notice)
    const stops = [
      useNotice.subscribe(({ notice }) => {
        say(notice)
      }),
      // What was said can name an amount.
      usePreferences.subscribe(({ hidden }, before) => {
        if (hidden && !before.hidden) hideUndo()
      }),
    ]
    return () => {
      for (const stop of stops) stop()
    }
  }, [])
  return <UndoToast />
}
