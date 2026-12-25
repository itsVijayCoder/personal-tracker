"use client"

import { useState } from "react"
import { call } from "@/client/api"
import { FirstRun } from "@/components/patterns/first-run"
import { PinPad } from "@/components/patterns/pin-pad"
import { accessContracts, LIMITS, pinProblem } from "../domain"
import { afterCheck } from "./fresh"
import { reasonOf } from "./passkeys"

const problems = {
  length: "An MPIN has six digits.",
  repeat: "Not the same digit six times. Choose another.",
  run: "Not six digits in a row. Choose another.",
}

interface ChoosePinProps {
  step?: { now: number; of: number }
  onDone: () => Promise<void> | void
}

/** Typed twice, as nobody can see what they typed. */
export function ChoosePin({ step, onDone }: ChoosePinProps) {
  const [entry, setEntry] = useState<{ attempt: number; first?: string; wrong?: string }>({
    attempt: 0,
  })

  const take = async (pin: string) => {
    const next = (more: { first?: string; wrong?: string }) => {
      setEntry({ attempt: entry.attempt + 1, ...more })
    }
    if (entry.first === undefined) {
      const problem = pinProblem(pin)
      next(problem === null ? { first: pin } : { wrong: problems[problem] })
      return
    }
    if (entry.first !== pin) {
      next({ wrong: "The two were not the same. Choose again." })
      return
    }
    try {
      await afterCheck(() => call(accessContracts.setPin, { pin }))
      await onDone()
    } catch (error) {
      next({ wrong: reasonOf(error) })
    }
  }

  return (
    <FirstRun
      {...(step && { step })}
      title="Choose an MPIN"
      note="Six digits. Avoid birthdays."
      foot={
        <PinPad
          length={LIMITS.pinLength}
          onComplete={(pin) => void take(pin)}
          attempt={entry.attempt}
          ask={entry.first === undefined ? "Enter six digits" : "Type it again"}
          {...(entry.wrong !== undefined && { wrong: entry.wrong })}
        />
      }
    />
  )
}
