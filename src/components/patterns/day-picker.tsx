"use client"

import { weekdayOf } from "@/components/text/day"
import { Input } from "@/components/ui/input"
import { addDays, type DateKey, dateKey } from "@/shared/date"
import { FormField } from "./form-field"

interface DayPickerProps {
  value: DateKey
  today: DateKey
  /** What stands in the field while it is not a day that can be picked. */
  typed: string | undefined
  onType: (typed: string | undefined) => void
  onPick: (date: DateKey) => void
  /** A button was pressed. The field may not be finished when its day is a real one. */
  onDone: () => void
}

/** Today and the six days before it as buttons, and a field for any other day that has been. */
export function DayPicker({ value, today, typed, onType, onPick, onDone }: DayPickerProps) {
  const isAhead = typed !== undefined && typed > today
  return (
    <>
      <div
        role="group"
        aria-label="The last seven days"
        className="grid grid-cols-[repeat(auto-fit,minmax(2.5rem,1fr))] gap-1.25"
      >
        {[-6, -5, -4, -3, -2, -1, 0].map((days) => {
          const date = addDays(today, days)
          return (
            <button
              key={date}
              type="button"
              aria-pressed={date === value}
              onClick={() => {
                onType(undefined)
                onPick(date)
                onDone()
              }}
              className="group press edge min-h-13.5 rounded-[14px] bg-secondary text-center aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              <span className="block text-[0.6875rem] text-muted-foreground group-aria-pressed:text-primary-foreground">
                {days === 0 ? "Today" : weekdayOf(date)}
              </span>{" "}
              <span className="block font-display text-lg leading-tight font-[640]">
                {Number(date.slice(-2))}
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-2.5">
        <FormField
          label="Another day"
          {...(isAhead && { error: "Choose today or a day before it." })}
        >
          <Input
            type="date"
            max={today}
            value={typed ?? value}
            onValueChange={(text) => {
              const { data } = dateKey.safeParse(text)
              const isPast = data !== undefined && data <= today
              onType(isPast ? undefined : text)
              if (isPast) onPick(data)
            }}
            className="min-h-12 px-3.5 py-2 text-lg"
          />
        </FormField>
      </div>
    </>
  )
}
