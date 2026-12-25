"use client"

import { useState } from "react"
import { call } from "@/client/api"
import { CheckRow } from "@/components/patterns/check-row"
import { CodeList } from "@/components/patterns/code-list"
import { FirstRun } from "@/components/patterns/first-run"
import { Button } from "@/components/ui/button"
import { accessContracts } from "../domain"
import { DoorMessage } from "./door-message"
import { afterCheck } from "./fresh"
import { useGate } from "./gate"
import { reasonOf } from "./passkeys"

interface SaveCodesProps {
  step?: { now: number; of: number }
  onDone: () => Promise<void> | void
}

/** Shows new recovery codes, once. After a refresh they are gone, so new ones are made. */
export function SaveCodes({ step, onDone }: SaveCodesProps) {
  const codes = useGate((gate) => gate.codes)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setMessage(undefined)
    try {
      await task()
    } catch (error) {
      setMessage(reasonOf(error))
    }
    setBusy(false)
  }
  const makeCodes = () =>
    run(async () => {
      useGate.setState({ codes: await afterCheck(() => call(accessContracts.newCodes, {})) })
      setSaved(false)
    })
  const goOn = (version: number) =>
    run(async () => {
      await call(accessContracts.codesSaved, { version })
      useGate.setState({ codes: null })
      await onDone()
    })
  const copy = (all: readonly string[]) =>
    run(async () => {
      await navigator.clipboard.writeText(all.join("\n"))
    })

  if (codes === null) {
    return (
      <FirstRun
        {...(step && { step })}
        title="Save these codes"
        note="Eight codes, shown once. Each works once, if you lose your passkeys. Codes from before stop working."
        foot={
          <>
            <DoorMessage>{message}</DoorMessage>
            <Button size="wide" disabled={busy} onClick={() => void makeCodes()}>
              Show new codes
            </Button>
          </>
        }
      />
    )
  }
  return (
    <FirstRun
      {...(step && { step })}
      title="Save these codes"
      note="Each works once, if you lose your passkeys."
      foot={
        <>
          <DoorMessage>{message}</DoorMessage>
          <Button
            size="wide"
            disabled={busy}
            onClick={() => {
              if (saved) void goOn(codes.version)
              else setMessage("Save them first, then tick the box.")
            }}
          >
            Continue
          </Button>
        </>
      }
    >
      <div>
        <CodeList codes={codes.codes} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3">
          <CheckRow label="I have saved these" checked={saved} onChange={setSaved} />
          <Button variant="ghost" className="px-0" onClick={() => void copy(codes.codes)}>
            Copy all
          </Button>
        </div>
      </div>
    </FirstRun>
  )
}
