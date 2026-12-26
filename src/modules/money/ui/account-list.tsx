"use client"

import { ListEditor } from "@/components/patterns/list-editor"
import { RowMark } from "@/components/patterns/list-row"
import { useSheet } from "@/components/patterns/use-sheet"
import { behaviourOf, type ListedAccount } from "../domain"
import { Balance } from "./balance"
import { AccountSheet } from "./later"
import { useReorder } from "./use-list-changes"
import { WithLists } from "./with-lists"

/** Every account, card and loan of the owner. */
export function AccountList() {
  const sheet = useSheet<ListedAccount | null>()
  const reorder = useReorder()
  return (
    <>
      <WithLists>
        {({ accounts, types }) => (
          <ListEditor
            items={accounts}
            row={(account) => {
              const type = types.find(({ id }) => id === account.typeId)
              const isLeftOut = behaviourOf(account.behaviour).mayCount && !account.counts
              return {
                lead: <RowMark name={type?.icon ?? "other"} colour={account.colour} />,
                ...(account.closed
                  ? { note: "Closed", tone: "off" }
                  : {
                      note: `${type?.name ?? ""}${isLeftOut ? ", not counted" : ""}`,
                      value: <Balance account={account} />,
                    }),
              }
            }}
            onAdd={() => {
              sheet.show(null)
            }}
            onEdit={sheet.show}
            onReorder={(ids) => {
              reorder({ list: "accounts", ids: [...ids] })
            }}
            addLabel="New account"
            empty="No accounts yet. Add the one you spend from first."
          />
        )}
      </WithLists>
      <AccountSheet sheet={sheet} />
    </>
  )
}
