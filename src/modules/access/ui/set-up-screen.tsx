"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ChoosePin } from "./choose-pin"
import { askState, useGate } from "./gate"
import { PasskeyForm } from "./passkey-form"
import { SaveCodes } from "./save-codes"

const of = 3

/** The first three steps. The server says which is missing, so a refresh goes on where it was. */
export function SetUpScreen() {
  const client = useQueryClient()
  const access = useGate((gate) => gate.access)
  const onDone = () => askState(client)
  if (access.is === "unlocked") {
    return access.missing === "pin" ? (
      <ChoosePin step={{ now: 2, of }} onDone={onDone} />
    ) : (
      <SaveCodes step={{ now: 3, of }} onDone={onDone} />
    )
  }
  return (
    <PasskeyForm
      kind="set-up"
      step={{ now: 1, of }}
      title="Set up your tracker"
      note="Enter the code you chose when you deployed it."
      label="Set-up code"
    />
  )
}
