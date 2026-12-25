"use client"

import { useState } from "react"
import { call } from "@/client/api"
import { FirstRun } from "@/components/patterns/first-run"
import { Icon } from "@/components/patterns/icon"
import { Button } from "@/components/ui/button"
import { accessContracts } from "../domain"
import { thisDevice } from "./device"
import { DoorMessage } from "./door-message"
import { askPasskey } from "./passkeys"
import { RecoverScreen } from "./later"
import { useDoor } from "./use-door"

const signIn = async () => {
  const answer = await askPasskey(await call(accessContracts.startSignIn, {}))
  await call(accessContracts.finishSignIn, { answer, name: thisDevice().name })
}

/** Once on every new device. */
export function SignInScreen() {
  const [recovers, setRecovers] = useState(false)
  const { busy, problem, run } = useDoor()
  if (recovers) {
    return (
      <RecoverScreen
        onBack={() => {
          setRecovers(false)
        }}
      />
    )
  }
  return (
    <FirstRun
      title="Welcome back"
      note="Sign in once on this device."
      foot={
        <div className="flex flex-col items-center gap-1.5">
          <DoorMessage>{problem}</DoorMessage>
          <Button size="wide" disabled={busy} onClick={() => void run(signIn)}>
            <Icon name="fingerprint" {...(busy && { className: "animate-draw" })} />
            Use passkey
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setRecovers(true)
            }}
          >
            Use a recovery code
          </Button>
        </div>
      }
    />
  )
}
