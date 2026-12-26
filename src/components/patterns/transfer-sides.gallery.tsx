"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { Amount } from "./amount"
import { TransferSides } from "./transfer-sides"

const nothing = () => undefined
const does = { onOpen: nothing, onSwap: nothing }
const bank = {
  name: "Main bank",
  icon: "bank",
  colour: "blue",
  note: <Amount value={31_221_00} size="small" tone="muted" />,
} as const
const ravi = {
  name: "Ravi",
  icon: "person",
  note: (
    <>
      owes you <Amount value={800_00} size="small" tone="muted" />
    </>
  ),
} as const

export const transferSides: GalleryEntry = {
  name: "transfer-sides",
  states: {
    "One to choose": () => (
      <TransferSides {...does} from={bank} to={null} open={null} space="closed-space" />
    ),
    "Both, and one is open": () => (
      <>
        <TransferSides {...does} from={bank} to={ravi} open="to" space="open-space" />
        <p id="open-space">The accounts and people.</p>
      </>
    ),
  },
}
