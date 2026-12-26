"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { askedAbout } from "../../domain"
import type { PartProps } from "./part"

const question = "Was this before you checked?"

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

/** Asks of each account by itself, and only where the answer changes what it holds. */
export function BeforeCheck({
  draft,
  snapshot,
  change,
}: Pick<PartProps, "draft" | "change"> & { snapshot: MoneySnapshot }) {
  return askedAbout(draft, snapshot).map(({ side, account: { name } }) => (
    <SettingRow
      key={side}
      title={question}
      note={name}
      control={
        <ChoiceRow
          label={question}
          value={(side === "from" ? draft.beforeCheck : draft.toBeforeCheck) ? "yes" : "no"}
          onChange={(answer) => {
            change({ do: "beforeCheck", side, is: answer === "yes" })
          }}
          options={answers}
        />
      }
    />
  ))
}
