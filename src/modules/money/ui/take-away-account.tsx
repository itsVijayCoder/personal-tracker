"use client"

import { useState } from "react"
import { ChoicePills } from "@/components/patterns/choice-pills"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { Button } from "@/components/ui/button"
import {
  isAboutChoice,
  isToSpend,
  type ListedAccount,
  type Obstacle,
  obstacleText,
} from "../domain"
import { useCloseAccount, useReopenAccount } from "./use-list-changes"

interface TakeAwayAccountProps {
  account: ListedAccount
  accounts: readonly ListedAccount[]
  onDone: () => void
  /** Opens another account, or a new one. */
  onOpen: (account: ListedAccount | null) => void
}

/** Closes an account, or deletes one that was never used. It says first what is in the way. */
export function TakeAwayAccount({ account, accounts, onDone, onOpen }: TakeAwayAccountProps) {
  const [asked, setAsked] = useState(false)
  const [insteadId, setInsteadId] = useState<string | null>(null)
  const close = useCloseAccount(account.name)
  const reopen = useReopenAccount()
  const write = useWriteAmount()
  const { id, version, closed, used, stops } = account

  if (closed) {
    return (
      <Button
        variant="secondary"
        size="wide"
        onClick={() => {
          reopen({ id, version })
          onDone()
        }}
      >
        Show it again
      </Button>
    )
  }
  // What can be settled by choosing another account here comes last.
  const others = stops.filter((obstacle) => !isAboutChoice(obstacle))
  const inTheWay = others.length > 0 ? others : stops

  const wayOut = (obstacle: Obstacle) => {
    if (obstacle.kind === "last-spendable") return ["Add another account", null] as const
    if (obstacle.kind !== "pays") return null
    const other = accounts.find((one) => one.id === obstacle.accountId)
    return other === undefined ? null : ([`Open ${other.name}`, other] as const)
  }
  return (
    <>
      <div role="alert" className="grid gap-2.5">
        {asked &&
          inTheWay.map((obstacle) => {
            const way = wayOut(obstacle)
            return (
              <div key={JSON.stringify(obstacle)}>
                <p>{obstacleText(obstacle, write)}</p>
                {way !== null && (
                  <Button
                    variant="secondary"
                    size="pill"
                    className="mt-1.5"
                    onClick={() => {
                      onOpen(way[1])
                    }}
                  >
                    {way[0]}
                  </Button>
                )}
              </div>
            )
          })}
      </div>
      {asked && inTheWay.length > 0 && others.length === 0 && (
        <ChoicePills
          label="Use this one instead"
          value={insteadId}
          onChange={setInsteadId}
          options={accounts
            .filter((one) => one.id !== id && !one.closed && isToSpend(one))
            .map((one) => ({ value: one.id, label: one.name }))}
        />
      )}
      <Button
        variant="destructive"
        size="wide"
        onClick={() => {
          if (others.length > 0 || (stops.length > 0 && insteadId === null)) {
            setAsked(true)
            return
          }
          close({ id, version, insteadId })
          onDone()
        }}
      >
        {used ? "Close this account" : "Delete this account"}
      </Button>
    </>
  )
}
