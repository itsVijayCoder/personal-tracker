"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { AccountPicker } from "./account-picker"
import { Amount } from "./amount"

const accounts = [
  {
    id: "card",
    name: "Everyday card",
    icon: "card",
    colour: "ink",
    note: (
      <>
        <Amount value={1_801_00} size="small" tone="muted" /> owed
      </>
    ),
  },
  {
    id: "bank",
    name: "Main bank",
    icon: "bank",
    colour: "blue",
    note: <Amount value={31_221_00} size="small" tone="muted" />,
  },
  {
    id: "wallet",
    name: "The wallet that is only for journeys",
    icon: "wallet",
    colour: "clay",
    note: <Amount value={300_00} size="small" tone="muted" />,
  },
] as const

function Accounts() {
  const [value, setValue] = useState("card")
  return (
    <div className="h-51">
      <AccountPicker
        label="Paid with"
        accounts={accounts}
        value={value}
        onPick={setValue}
        onNew={() => undefined}
      />
    </div>
  )
}

function AccountsAndPeople() {
  const [value, setValue] = useState("ravi")
  return (
    <div className="h-51">
      <AccountPicker
        label="To"
        accounts={accounts.slice(0, 1)}
        people={{
          all: [{ id: "ravi", name: "Ravi", note: "nothing open" }],
          onAdd: () => true,
        }}
        value={value}
        onPick={setValue}
        onNew={() => undefined}
      />
    </div>
  )
}

export const accountPicker: GalleryEntry = {
  name: "account-picker",
  states: { "One is chosen": Accounts, "With people": AccountsAndPeople },
}
