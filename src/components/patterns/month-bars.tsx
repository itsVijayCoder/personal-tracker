"use client"

import { useRef } from "react"
import { Choices } from "@/components/ui/choices"
import type { Paise } from "@/shared/money"
import { ChartFrame } from "./chart-frame"
import { barPath, heightsBetween, slotsOf } from "./chart-scale"
import { useRoom } from "./use-room"
import { useWriteAmount } from "./use-write-amount"

interface MonthBar {
  key: string
  /** Under the bar: "Dec". */
  label: string
  name: string
  /** Null where nobody knows it. */
  value: Paise | null
}

interface MonthBarsProps {
  /** What it shows, for a screen reader. */
  title: string
  months: readonly MonthBar[]
  value: string
  onChange: (key: string) => void
  /** An amount that stands across all months, with its name. */
  guide?: { amount: Paise; label: string } | undefined
}

const above = 34
const least = 2

/** One amount for each month. A month is chosen by a press or with the arrow keys. */
export function MonthBars({ title, months, value, onChange, guide }: MonthBarsProps) {
  const plot = useRef<HTMLDivElement>(null)
  const room = useRoom(plot)
  const write = useWriteAmount()
  const { slot, middle } = slotsOf(months.length, { width: room?.width ?? 0 }, 0)
  const foot = room?.height ?? 0
  const top = heightsBetween(
    // A bar rises from the foot, so more that came back than went out leaves the others as they are.
    [guide?.amount ?? 0, ...months.map((month) => month.value ?? 0)].map((one) => Math.max(0, one)),
    { foot, top: above },
  )
  return (
    <ChartFrame
      title={title}
      table={{
        columns: ["Month", "Amount"],
        rows: months.map(({ name, value: amount }) => ({ name, values: [amount] })),
      }}
    >
      <div ref={plot} className="h-33">
        {room !== null && (
          <svg aria-hidden className="mark block size-full">
            {months.map(({ key, value: amount }, at) =>
              amount === null || amount <= 0 ? null : (
                <path
                  key={key}
                  {...(key === value && { "data-on": true })}
                  data-slot="bar"
                  d={barPath({
                    ...{ middle: middle(at), width: slot * 0.45, foot },
                    height: Math.max(least, foot - top(amount)),
                  })}
                  className="fill-money opacity-42 data-on:opacity-100"
                />
              ),
            )}
            {guide && (
              <g data-slot="guide">
                <line
                  x2={room.width}
                  y1={top(guide.amount)}
                  y2={top(guide.amount)}
                  className="stroke-muted-foreground stroke-[1.5px] [stroke-dasharray:6_4]"
                />
                <text
                  x={room.width}
                  y={top(guide.amount) - 6}
                  textAnchor="end"
                  className="fill-muted-foreground stroke-card stroke-4 text-xs [paint-order:stroke] [stroke-linejoin:round]"
                >
                  {guide.label}
                </text>
              </g>
            )}
          </svg>
        )}
      </div>
      <Choices
        label={title}
        value={value}
        onChange={onChange}
        options={months.map(({ key, label, name, value: amount }) => ({
          ...{ value: key, label, name, amount },
        }))}
        className="grid auto-cols-fr grid-flow-col text-xs text-muted-foreground"
        // It reaches up over its bar.
        optionClassName="relative cursor-pointer pt-1.5 pb-3 text-center before:absolute before:inset-x-0 before:-top-33 before:bottom-0 data-checked:font-bold data-checked:text-foreground"
      >
        {({ label, name, amount }, id) => (
          <>
            <span aria-hidden>{label}</span>
            <span id={id} className="sr-only">
              {name}, {amount === null ? "Not known" : write(amount)}
            </span>
          </>
        )}
      </Choices>
    </ChartFrame>
  )
}
