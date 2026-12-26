"use client"

import { useState } from "react"
import { closeEntry, useEntryScreen } from "@/client/stores/entry"
import { ButtonPair } from "@/components/patterns/button-pair"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { Button } from "@/components/ui/button"
import { isWritten } from "../domain"
import { forms } from "./forms"

/** Where everything is added. It stands once in the app and opens from anywhere. */
export function EntryScreen() {
  const { open, times, draft, saving, unanswered } = useEntryScreen()
  const [isAsking, setAsking] = useState(false)
  const [{ Form }] = forms
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={() => {
        // What was sent is not lost: it comes back here if it is refused.
        if (saving) useEntryScreen.setState({ open: false })
        else if (draft !== null && isWritten(draft)) setAsking(true)
        else closeEntry()
      }}
      title="Add"
      size="full"
    >
      <Form key={times} />
      <ResponsiveSheet
        open={open && isAsking}
        onOpenChange={setAsking}
        title="Throw this entry away?"
        description={
          unanswered === null
            ? "It is not saved yet."
            : "The last try may be saved. You will find it under All entries."
        }
      >
        <ButtonPair>
          <Button
            variant="secondary"
            onClick={() => {
              setAsking(false)
            }}
          >
            Keep writing
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              setAsking(false)
              closeEntry()
            }}
          >
            Throw it away
          </Button>
        </ButtonPair>
      </ResponsiveSheet>
    </ResponsiveSheet>
  )
}
