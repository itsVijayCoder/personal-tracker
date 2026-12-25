"use client"

import { Button } from "@/components/ui/button"
import { PasskeyForm } from "./passkey-form"

/** For somebody who has lost every passkey. */
export function RecoverScreen({ onBack }: { onBack: () => void }) {
  return (
    <PasskeyForm
      kind="recovery"
      title="Use a recovery code"
      note="It works once and makes a new passkey here. Your old passkeys, your MPIN and every other device stop working."
      label="Recovery code"
      other={
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      }
    />
  )
}
