"use client"

import { useState } from "react"
import { closeEntry, holdsWork, useEntryScreen } from "@/client/stores/entry"
import { ButtonPair } from "@/components/patterns/button-pair"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { Button } from "@/components/ui/button"
import { AskingGoals } from "@/modules/money/ui"
import { forms } from "./forms"

/** Where everything is added. It stands once in the app and opens from anywhere. */
export function EntryScreen() {
  const { open, times, draft, saving, unanswered } = useEntryScreen()
  const [isAsking, setAsking] = useState(false)
  const [{ Form }] = forms
  const isChange = draft !== null && draft.editing !== null
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={() => {
        // What was sent is not lost: it comes back here if it is refused.
        if (saving) useEntryScreen.setState({ open: false })
        else if (holdsWork({ draft, unanswered })) setAsking(true)
        else closeEntry()
      }}
      title={isChange ? "Change entry" : "Add"}
      size="full"
    >
      <Form key={times} />
      <AskingGoals isOpen={open} />
      <ResponsiveSheet
        open={open && isAsking}
        onOpenChange={setAsking}
        title={isChange ? "Throw these changes away?" : "Throw this entry away?"}
        description={
          unanswered === null
            ? isChange
              ? "The entry stays as it was."
              : "It is not saved yet."
            : `The last try may have worked. You will find it under ${
                unanswered.as === "plan" ? "Bills and subscriptions" : "All entries"
              }.`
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
            {isChange ? "Throw them away" : "Throw it away"}
          </Button>
        </ButtonPair>
      </ResponsiveSheet>
    </ResponsiveSheet>
  )
}
