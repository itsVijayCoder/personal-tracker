"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useRef } from "react"
import { call } from "@/client/api"
import type { Answer } from "@/client/use-answer"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { Button } from "@/components/ui/button"
import { accessContracts, type PasskeyInList } from "../domain"
import { AccessList } from "./access-list"
import { thisDevice } from "./device"
import { afterCheck, checkAgain } from "./fresh"
import { makePasskey } from "./passkeys"
import { SheetProblem } from "./sheet-problem"
import { useTask } from "./use-task"

interface PasskeysSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  passkeys: Answer<PasskeyInList[]>
}

export function PasskeysSheet({ passkeys, ...sheet }: PasskeysSheetProps) {
  const client = useQueryClient()
  const { busy, problem, run } = useTask()
  const isOnly = passkeys.is === "there" && passkeys.data.length === 1

  /*
   * The check comes first: a passkey that was made and then refused would stay on the device. If only
   * the second window was closed, or the browser wants a press for it, the check is not repeated.
   */
  const checked = useRef(false)
  const add = () =>
    run(async () => {
      if (!checked.current) await checkAgain()
      checked.current = true
      const answer = await makePasskey(await call(accessContracts.startAddPasskey, {}))
      await afterCheck(() => call(accessContracts.addPasskey, { answer, name: thisDevice().name }))
      checked.current = false
      await client.invalidateQueries()
    })
  /* Asked every time, also with a check left over: there is no undo for this. */
  const remove = ({ id }: PasskeyInList) =>
    run(async () => {
      await checkAgain()
      await call(accessContracts.removePasskey, { id })
      await client.invalidateQueries()
    })

  return (
    <ResponsiveSheet
      {...sheet}
      title="Passkeys"
      description={
        isOnly
          ? "One is enough, two are safer. Keep the second on another device, in case you lose this one."
          : "Each one opens the app on any device that has it."
      }
    >
      <AccessList
        items={passkeys}
        {...(!isOnly && {
          action: { label: "Remove", disabled: busy, onPress: (one) => void remove(one) },
        })}
      />
      <SheetProblem>{problem}</SheetProblem>
      <Button size="wide" disabled={busy} onClick={() => void add()}>
        Add a passkey
      </Button>
    </ResponsiveSheet>
  )
}
