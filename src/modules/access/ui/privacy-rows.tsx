"use client"

import { type ReactNode, useState } from "react"
import { type Answer, useAnswer } from "@/client/use-answer"
import { SettingRow } from "@/components/patterns/setting-row"
import { accessContracts } from "../domain"
import { DevicesSheet, PasskeysSheet } from "./later"

type Sheet = "passkeys" | "devices"

/** What Settings has about getting in, below the choices about the lock. */
export function PrivacyRows() {
  const devices = useAnswer(accessContracts.devices, {})
  const passkeys = useAnswer(accessContracts.passkeys, {})
  const [open, setOpen] = useState<Sheet>()

  const opens = (sheet: Sheet, title: string, list: Answer<unknown[]>): ReactNode => (
    <SettingRow
      title={title}
      value={list.is === "there" ? list.data.length : undefined}
      onPress={() => {
        setOpen(sheet)
      }}
    />
  )
  const sheet = (name: Sheet) => ({
    open: open === name,
    onOpenChange: (next: boolean) => {
      setOpen(next ? name : undefined)
    },
  })
  return (
    <>
      <SettingRow title="Change MPIN" href="/settings/mpin" />
      {opens("passkeys", "Passkeys", passkeys)}
      {opens("devices", "Signed-in devices", devices)}
      <SettingRow title="New recovery codes" href="/settings/codes" />
      <PasskeysSheet {...sheet("passkeys")} passkeys={passkeys} />
      <DevicesSheet {...sheet("devices")} devices={devices} />
    </>
  )
}
