"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { FormField } from "@/components/patterns/form-field"
import { SettingRow } from "@/components/patterns/setting-row"
import { Stepper } from "@/components/patterns/stepper"
import { Input } from "@/components/ui/input"
import { everyText, longestPause, type Repeat } from "../domain"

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

interface HowOftenProps {
  repeat: Repeat | null
  onChange: (repeat: Repeat | null) => void
}

/** Whether something comes again, and after how many weeks, months or years. */
export function HowOften({ repeat, onChange }: HowOftenProps) {
  return (
    <>
      <SettingRow
        title="Repeats"
        control={
          <ChoiceRow
            label="Repeats"
            value={repeat?.unit ?? "no"}
            onChange={(unit) => {
              onChange(unit === "no" ? null : { unit, every: 1 })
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
            onChange({ ...repeat, every })
          }}
        />
      )}
    </>
  )
}

interface CancelLinkProps {
  value: string
  onChange: (value: string) => void
  isWrong: boolean
}

/** Where a subscription is cancelled with whoever provides it. */
export const CancelLink = ({ value, onChange, isWrong }: CancelLinkProps) => (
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
      value={value}
      onValueChange={onChange}
      className="min-h-12 px-3.5 py-2 text-lg"
    />
  </FormField>
)
