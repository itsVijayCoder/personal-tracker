"use client"

import { BeforeCheckRow } from "@/modules/money/ui"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { askedAbout } from "../../domain"
import type { PartProps } from "./part"

/** Asks of each account by itself, and only where the answer changes what it holds. */
export function BeforeCheck({
  draft,
  lists,
  snapshot,
  change,
}: PartProps & { snapshot: MoneySnapshot }) {
  return askedAbout(draft, snapshot, lists).map(({ side, account: { name } }) => (
    <BeforeCheckRow
      key={side}
      name={name}
      value={side === "from" ? draft.beforeCheck : draft.toBeforeCheck}
      onChange={(is) => {
        change({ do: "beforeCheck", side, is })
      }}
    />
  ))
}
