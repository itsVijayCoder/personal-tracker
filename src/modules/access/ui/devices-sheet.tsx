"use client"

import { useQueryClient } from "@tanstack/react-query"
import { call } from "@/client/api"
import { closeApp } from "@/client/changes"
import type { Answer } from "@/client/use-answer"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { accessContracts, type DeviceInList } from "../domain"
import { AccessList } from "./access-list"
import { tellTabs } from "./gate"
import { SheetProblem } from "./sheet-problem"
import { useTask } from "./use-task"

interface DevicesSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  devices: Answer<DeviceInList[]>
}

export function DevicesSheet({ devices, ...sheet }: DevicesSheetProps) {
  const client = useQueryClient()
  const { busy, problem, run } = useTask()

  const signOut = ({ id, current }: DeviceInList) =>
    run(async () => {
      if (current) {
        await call(accessContracts.signOut, {})
        closeApp(client, "signed_out")
        tellTabs()
        return
      }
      await call(accessContracts.signOutDevice, { id })
      await client.invalidateQueries()
    })

  return (
    <ResponsiveSheet
      {...sheet}
      title="Signed-in devices"
      description="One that is signed out needs a passkey to come back."
    >
      <AccessList
        items={devices}
        action={{ label: "Sign out", disabled: busy, onPress: (device) => void signOut(device) }}
      />
      <SheetProblem>{problem}</SheetProblem>
    </ResponsiveSheet>
  )
}
