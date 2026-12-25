"use client"

import { type ReactNode, useId, useState } from "react"
import { call } from "@/client/api"
import { FirstRun } from "@/components/patterns/first-run"
import { FormField } from "@/components/patterns/form-field"
import { Icon } from "@/components/patterns/icon"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { accessContracts } from "../domain"
import { thisDevice } from "./device"
import { useGate } from "./gate"
import { makePasskey } from "./passkeys"
import { useDoor } from "./use-door"

interface PasskeyFormProps {
  title: string
  note: string
  label: string
  step?: { now: number; of: number }
  /** Which code it is, and so what it opens. */
  kind: "set-up" | "recovery"
  other?: ReactNode
}

const { startSetUp, finishSetUp, startRecovery, finishRecovery } = accessContracts

async function open(kind: PasskeyFormProps["kind"], code: string): Promise<void> {
  const { name } = thisDevice()
  if (kind === "recovery") {
    const answer = await makePasskey(await call(startRecovery, { code }))
    useGate.setState({ codes: await call(finishRecovery, { answer, name }) })
    return
  }
  const answer = await makePasskey(await call(startSetUp, { code }))
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  useGate.setState({ codes: await call(finishSetUp, { answer, name, timeZone }) })
}

/** A code from a paper or a password manager, which lets this device make a passkey. */
export function PasskeyForm({ kind, label, other, ...screen }: PasskeyFormProps) {
  const [code, setCode] = useState("")
  const { busy, problem, run } = useDoor()
  const id = useId()
  return (
    <FirstRun
      {...screen}
      foot={
        <div className="flex flex-col items-center gap-1.5">
          <Button type="submit" form={id} size="wide" disabled={busy}>
            <Icon name="fingerprint" {...(busy && { className: "animate-draw" })} />
            Create passkey
          </Button>
          {other}
        </div>
      }
    >
      <form
        id={id}
        onSubmit={(event) => {
          event.preventDefault()
          void run(() => open(kind, code))
        }}
      >
        <FormField label={label} {...(problem !== undefined && { error: problem })}>
          <Input
            value={code}
            onValueChange={setCode}
            required
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="font-mono text-foreground uppercase"
          />
        </FormField>
      </form>
    </FirstRun>
  )
}
