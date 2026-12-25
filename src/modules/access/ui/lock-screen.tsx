"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ApiError, call } from "@/client/api"
import { now } from "@/client/clock"
import { Icon } from "@/components/patterns/icon"
import { PinPad } from "@/components/patterns/pin-pad"
import { SkyScreen } from "@/components/patterns/sky-screen"
import { Button } from "@/components/ui/button"
import { accessContracts, type AccessState, LIMITS } from "../domain"
import { thisDevice } from "./device"
import { DoorMessage } from "./door-message"
import { askState, useGate } from "./gate"
import { askPasskey } from "./passkeys"
import { RecoverScreen } from "./later"
import { useDoor } from "./use-door"

/** The design writes "Friday 25 December", in the order of an Indian calendar. */
const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" })

const triesLeft = (count: number) => `Wrong MPIN. ${count} ${count === 1 ? "try" : "tries"} left.`

/** Over whatever page was open. It shows no figure, no count and always a clear sky. */
export function LockScreen({
  pinTriesLeft,
  fingerprintFirst,
}: Pick<Extract<AccessState, { is: "locked" }>, "pinTriesLeft" | "fingerprintFirst">) {
  const client = useQueryClient()
  const { busy, problem, run } = useDoor()
  const [view, setView] = useState<"passkey" | "pin" | "recover">(
    fingerprintFirst || (pinTriesLeft ?? 0) === 0 ? "passkey" : "pin",
  )
  const [entry, setEntry] = useState<{ attempt: number; wrong?: string }>({ attempt: 0 })
  const pad = useRef<HTMLDivElement>(null)
  const { thing, check, yours } = thisDevice()
  const pinIsOff = pinTriesLeft === 0
  const needsRecovery = problem !== undefined || pinIsOff

  const unlock = async (quietly = false) => {
    await run(
      async () => {
        const answer = await askPasskey(await call(accessContracts.startUnlock, {}))
        await call(accessContracts.finishUnlock, { answer })
      },
      { quietly },
    )
  }

  const asksAtOnce = useGate((gate) => gate.asksAtOnce)
  const unlockAtOnce = useEffectEvent(() => {
    useGate.setState({ asksAtOnce: false })
    if (view !== "recover") void unlock(true)
  })
  useEffect(() => {
    if (asksAtOnce && fingerprintFirst) unlockAtOnce()
  }, [asksAtOnce, fingerprintFirst])

  useEffect(() => {
    if (view === "pin") pad.current?.querySelector("button")?.focus()
  }, [view])

  const tryPin = async (pin: string) => {
    const again = (wrong?: string) => {
      setEntry(({ attempt }) => ({ attempt: attempt + 1, ...(wrong !== undefined && { wrong }) }))
    }
    try {
      await call(accessContracts.unlockWithPin, { pin })
      await askState(client)
    } catch (error) {
      const left = error instanceof ApiError ? error.detail.left : undefined
      if (left !== undefined) {
        useGate.setState({
          access: { is: "locked", pinTriesLeft: Number(left), fingerprintFirst },
        })
        again(triesLeft(Number(left)))
        return
      }
      // Nobody knows whether this try counted, or whether the app is open now.
      await askState(client)
      again("That did not reach the app. Enter it again.")
    }
  }

  if (view === "recover") {
    return (
      <RecoverScreen
        onBack={() => {
          setView("passkey")
        }}
      />
    )
  }
  const recovery = (
    <Button
      variant="ghost"
      onClick={() => {
        setView("recover")
      }}
    >
      Use a recovery code
    </Button>
  )
  return (
    <SkyScreen
      title="Hello again"
      note={day.format(now())}
      horizon={view === "passkey"}
      foot={
        view === "pin" ? (
          <div ref={pad}>
            <DoorMessage>{problem}</DoorMessage>
            <PinPad
              length={LIMITS.pinLength}
              onComplete={(pin) => void tryPin(pin)}
              attempt={entry.attempt}
              {...(entry.wrong !== undefined && { wrong: entry.wrong })}
              {...(pinIsOff && { off: true, wrong: `MPIN is off on this ${thing}. Use ${yours}.` })}
              other={{
                face: <Icon name="fingerprint" {...(busy && { className: "animate-draw" })} />,
                label: `Use ${check}`,
                onPress: () => void unlock(),
              }}
            />
            {needsRecovery && <div className="text-center">{recovery}</div>}
          </div>
        ) : (
          <div className="flex flex-col items-center text-center font-semibold">
            <DoorMessage>{problem}</DoorMessage>
            {pinIsOff && (
              <p className="mb-4 font-normal">
                MPIN is off. Five wrong tries on this {thing}. Unlock with {yours} to turn it back
                on.
              </p>
            )}
            <Button
              size="round"
              className="mt-2 mb-3.5"
              aria-label={`Unlock with ${check}`}
              onClick={() => void unlock()}
            >
              <Icon name="fingerprint" {...(busy && { className: "animate-draw" })} />
            </Button>
            <p aria-hidden>Unlock with {check}</p>
            {pinTriesLeft !== null && !pinIsOff && (
              <Button
                variant="ghost"
                className="mt-1.5 px-6"
                onClick={() => {
                  setView("pin")
                }}
              >
                Use MPIN
              </Button>
            )}
            {needsRecovery && recovery}
          </div>
        )
      }
    />
  )
}
