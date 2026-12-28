"use client"

import { useQueryClient } from "@tanstack/react-query"
import { moneySteps } from "../domain"
import { ChoosePin } from "./choose-pin"
import { askState, useGate } from "./gate"
import { MoneySteps } from "./money-steps"
import { PasskeyForm } from "./passkey-form"
import { SaveCodes } from "./save-codes"

/** The passkey, the MPIN and the codes, and then money. */
const beforeMoney = 3
const of = beforeMoney + moneySteps.length

/** The steps of the first run. The server says which is missing, so any device goes on there. */
export function SetUpScreen() {
  const client = useQueryClient()
  const access = useGate((gate) => gate.access)
  const onDone = () => askState(client)
  if (access.is === "unlocked") {
    const { missing } = access
    if (missing === "pin") return <ChoosePin step={{ now: 2, of }} onDone={onDone} />
    if (missing === "codes" || missing === null) {
      return <SaveCodes step={{ now: beforeMoney, of }} onDone={onDone} />
    }
    const now = beforeMoney + 1 + moneySteps.indexOf(missing)
    return <MoneySteps missing={missing} step={{ now, of }} />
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
