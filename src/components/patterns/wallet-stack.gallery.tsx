"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import type { Colour } from "./colours"
import type { IconName } from "./icon"
import { WalletStack } from "./wallet-stack"

const cards = [
  ["Everyday card", "card", "ink", "Credit card", 1_801, "Closes 26 Dec, leaves your bank 15 Jan"],
  ["Online card", "card", "violet", "Credit card", 1_160, "Closes 2 Jan, leaves your bank 20 Jan"],
  ["Main bank", "bank", "blue", "Bank account", 31_221, "Counted in safe to spend"],
  ["Home account", "bank", "teal", "Bank account", 8_500, "Not counted in safe to spend"],
  ["Cash", "cash", "steel", "", 1_340, "Counted in safe to spend"],
  ["Travel wallet", "wallet", "clay", "Wallet", 300, "Counted in safe to spend"],
  ["Festival savings club", "bank", "plum", "", 99_99_999, "Counted in safe to spend"],
  ["Shop account", "bank", "indigo", "Bank account", -2_400, "Counted in safe to spend"],
] as const satisfies readonly (readonly [string, IconName, Colour, string, number, string])[]

function Example({ count, chosen = "0" }: { count: number; chosen?: string }) {
  const [id, setId] = useState(chosen)
  return (
    <WalletStack
      label="An example"
      cards={cards.slice(0, count).map(([name, icon, colour, type, amount, note], at) => ({
        ...{ id: String(at), name, icon, colour, type, note, amount: rupees(amount) },
        balance: (
          <>
            <Amount value={rupees(amount)} size="small" />
            {type === "Credit card" && " owed"}
          </>
        ),
      }))}
      value={id}
      onChange={setId}
    />
  )
}

export const walletStack: GalleryEntry = {
  name: "wallet-stack",
  states: {
    "Six accounts": () => <Example count={6} />,
    "Another one in front": () => <Example count={6} chosen="3" />,
    "All eight colours": () => <Example count={8} chosen="6" />,
    One: () => <Example count={1} />,
  },
}
