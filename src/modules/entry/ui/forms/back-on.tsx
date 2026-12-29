"use client"

import { FormField } from "@/components/patterns/form-field"
import { shortDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { MoneyLists } from "@/modules/money/domain"
import { lastDayAhead } from "@/modules/timeline/domain"
import { addDays, type DateKey, dateKey } from "@/shared/date"
import { type Draft, wayBack } from "../../domain"
import type { PartProps } from "./part"

/** How it comes back, when a day can be said for that. Not for what repeats or moves later itself. */
export const mayComeBack = (draft: Draft, lists: MoneyLists, today: DateKey) =>
  draft.repeat === null && draft.date <= today ? wayBack(draft, lists) : null

/** "No" is said where nothing is chosen, as for what repeats. */
export const nameOfBack = ({ backOn }: Draft, today: DateKey): string =>
  backOn === null ? "No" : shortDayText(backOn, today)

interface BackOnProps extends Pick<PartProps, "draft" | "change"> {
  today: DateKey
  way: { name: string }
  /** What stands in the field while it is no day that can be picked. */
  typed: string | undefined
  onType: (typed: string | undefined) => void
}

/** The day on which what is lent or borrowed is paid back. It goes on the horizon. */
export function BackOn({ draft: { backOn }, change, today, way, typed, onType }: BackOnProps) {
  const [first, last] = [addDays(today, 1), lastDayAhead(today)]
  const isWrong = typed !== undefined && dateKey.safeParse(typed).success
  return (
    <>
      <FormField
        label={`${way.name} on`}
        note="It goes on your horizon. Without a day it stays open until you say it is paid."
        {...(isWrong && { error: "Choose a day to come, within the next ten years." })}
      >
        <Input
          type="date"
          min={first}
          max={last}
          value={typed ?? backOn ?? ""}
          onValueChange={(text) => {
            const { data } = dateKey.safeParse(text)
            const isAllowed = data !== undefined && data >= first && data <= last
            onType(isAllowed || text === "" ? undefined : text)
            if (isAllowed) change({ do: "backOn", backOn: data })
            else if (text === "") change({ do: "backOn", backOn: null })
          }}
          className="min-h-12 px-3.5 py-2 text-lg"
        />
      </FormField>
      {backOn !== null && (
        <Button
          variant="secondary"
          size="pill"
          className="mt-2.5"
          onClick={() => {
            onType(undefined)
            change({ do: "backOn", backOn: null })
          }}
        >
          No day
        </Button>
      )}
    </>
  )
}
