"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { ListEditor } from "./list-editor"
import { RowMark } from "./list-row"

const accounts = [
  { id: "main", name: "Main bank", note: "Bank account", icon: "bank", colour: "blue" },
  { id: "card", name: "Everyday card", note: "Credit card", icon: "card", colour: "ink" },
  { id: "cash", name: "Cash", note: "Cash", icon: "cash", colour: "teal" },
  { id: "old", name: "An old card with a long name", note: "Closed", icon: "card", colour: "clay" },
] as const
const nothing = () => undefined

function Accounts({ groups }: { groups?: Parameters<typeof ListEditor<Account>>[0]["groups"] }) {
  const [ids, setIds] = useState<readonly string[]>(accounts.map(({ id }) => id))
  return (
    <ListEditor<Account>
      items={ids.flatMap((id) => accounts.filter((account) => account.id === id))}
      row={({ id, note, icon, colour }) => ({
        lead: <RowMark name={icon} colour={colour} />,
        note,
        value: <Amount value={rupees(1801)} />,
        tone: id === "old" ? "off" : "plain",
      })}
      onAdd={nothing}
      onEdit={nothing}
      onReorder={setIds}
      addLabel="New account"
      empty="Add the first one."
      {...(groups && { groups })}
    />
  )
}
type Account = (typeof accounts)[number]

export const listEditor: GalleryEntry = {
  name: "list-editor",
  states: {
    "In one box": () => <Accounts />,
    "In groups": () => (
      <Accounts
        groups={[
          {
            title: "Money I can spend",
            note: "Counts in safe to spend.",
            holds: ({ colour }) => colour === "blue" || colour === "teal",
          },
          {
            title: "Owed, cleared every month",
            note: "Comes off safe to spend straight away.",
            holds: ({ colour }) => colour === "ink" || colour === "clay",
          },
        ]}
      />
    ),
    Empty: () => (
      <ListEditor
        items={[]}
        row={() => ({})}
        onAdd={nothing}
        onEdit={nothing}
        onReorder={nothing}
        addLabel="New account"
        empty="No accounts yet. Add the one you spend from first."
      />
    ),
  },
}
