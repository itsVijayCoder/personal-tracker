"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { FormField } from "@/components/patterns/form-field"
import { SettingRow } from "@/components/patterns/setting-row"
import { Stepper } from "@/components/patterns/stepper"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { everyText, longestPause } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { isForSubscription, linkOf, type Repeat } from "../../domain"
import type { PartProps } from "./part"

const units = { week: "Weekly", month: "Monthly", year: "Yearly" } as const
const options = [
  { value: "no", label: "No" },
  { value: "week", label: units.week },
  { value: "month", label: units.month },
  { value: "year", label: units.year },
] as const

/** "Monthly", or "Every 3 months". */
export function repeatName({ unit, every }: Repeat): string {
  if (every === 1) return units[unit]
  const text = everyText({ repeats: unit, every }) ?? ""
  return `E${text.slice(1)}`
}

/** How often an entry comes again, and for a subscription how it starts and where it ends. */
export function RepeatChoice({ draft, lists, change, today }: PartProps & { today: DateKey }) {
  const { repeat, isTrial, date, cancelUrl } = draft
  const link = cancelUrl.trim()
  // Somebody who has only typed the start of a link has made no mistake yet.
  const isWrong = linkOf(draft) === undefined && !"https://".startsWith(link)
  return (
    <>
      <SettingRow
        title="Repeats"
        control={
          <ChoiceRow
            label="Repeats"
            value={repeat?.unit ?? "no"}
            onChange={(unit) => {
              change({ do: "repeat", repeat: unit === "no" ? null : { unit, every: 1 } })
            }}
            options={options}
          />
        }
      />
      {repeat && (
        <Stepper
          label="Every"
          value={repeat.every}
          min={1}
          max={longestPause[repeat.unit]}
          step={1}
          format={(every) => `Every ${String(every)}`}
          unit={repeat.every === 1 ? repeat.unit : `${repeat.unit}s`}
          onChange={(every) => {
            change({ do: "repeat", repeat: { ...repeat, every } })
          }}
        />
      )}
      {isForSubscription(draft, lists) && (
        <>
          <SettingRow
            title="Free trial"
            note={
              isTrial && date > today
                ? "It ends on the day under When"
                : "Nothing is charged before it ends"
            }
            control={
              <Switch
                checked={isTrial}
                onCheckedChange={(is) => {
                  change({ do: "trial", is, today })
                }}
              />
            }
          />
          <div className="pb-2">
            <FormField
              label="Where to cancel it"
              note="Optional. The app opens this page when you cancel it here."
              {...(isWrong && { error: "Use a link with https." })}
            >
              <Input
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={500}
                placeholder="https://"
                value={cancelUrl}
                onValueChange={(text) => {
                  change({ do: "cancelUrl", text })
                }}
                className="min-h-12 px-3.5 py-2 text-lg"
              />
            </FormField>
          </div>
        </>
      )}
    </>
  )
}
