"use client"

import { useRef } from "react"
import { Choices } from "@/components/ui/choices"
import type { Paise } from "@/shared/money"
import { ChartFrame } from "./chart-frame"
import { barPath, heightsBetween, slotsOf } from "./chart-scale"
import { useRoom } from "./use-room"
import { useWriteAmount } from "./use-write-amount"

/** Two amounts of one month. */
export interface BarPair {
  key: string
  /** Under the bars: "Dec". */
  label: string
  name: string
  /** Null where nobody knows them. */
  values: readonly [Paise, Paise] | null
}

interface PairedBarsProps {
  /** What it shows, for a screen reader. */
  title: string
  /** What the first and the second bar of each pair are. */
  names: readonly [string, string]
  pairs: readonly BarPair[]
  value: string
  onChange: (key: string) => void
}

const above = 8
const least = 2
const widest = 20
const looks = [
  { bar: "fill-on-sky opacity-66 data-on:opacity-100", key: "" },
  { bar: "fill-on-sky opacity-24 data-on:opacity-38", key: "opacity-38" },
] as const

/** Two bars for each month on one scale. A month is chosen by a press or with the arrow keys. */
export function PairedBars({ title, names, pairs, value, onChange }: PairedBarsProps) {
  const plot = useRef<HTMLDivElement>(null)
  const room = useRoom(plot)
  const write = useWriteAmount()

  const { slot, middle } = slotsOf(pairs.length, { width: room?.width ?? 0 })
  const foot = room?.height ?? 0
  const width = Math.min(widest, slot / 2 - 6)
  const top = heightsBetween(
    // A bar rises from the foot, so more that came back than went out leaves the others as they are.
    pairs.flatMap(({ values }) => (values ?? []).map((amount) => Math.max(0, amount))),
    { foot, top: above },
  )

  return (
    <ChartFrame
      title={title}
      table={{
        columns: ["Month", ...names],
        rows: pairs.map(({ name, values }) => ({ name, values: values ?? [null, null] })),
      }}
    >
      <div className="relative [--ring:var(--on-sky)]">
        <div ref={plot} className="h-30 wide:h-33">
          {room !== null && (
            <svg aria-hidden className="mark block size-full">
              {pairs.flatMap(({ key, values }, at) =>
                (values ?? []).map((amount, which) =>
                  amount <= 0 ? null : (
                    <path
                      key={`${key} ${which}`}
                      {...(key === value && { "data-on": true })}
                      data-slot="bar"
                      d={barPath({
                        ...{ middle: middle(at) + (which - 0.5) * (width + 2), width, foot },
                        height: Math.max(least, foot - top(amount)),
                      })}
                      className={looks[which === 0 ? 0 : 1].bar}
                    />
                  ),
                ),
              )}
            </svg>
          )}
        </div>
        <div className="bg-background px-5.5 pb-2 text-xs text-muted-foreground">
          <Choices
            label={title}
            value={value}
            onChange={onChange}
            options={pairs.map((pair) => ({ ...pair, value: pair.key }))}
            className="grid auto-cols-fr grid-flow-col"
            // It reaches up over its bars.
            optionClassName="cursor-pointer pt-1.5 pb-1 text-center before:absolute before:inset-x-0 before:-top-30 before:bottom-0 relative data-checked:font-bold data-checked:text-foreground wide:before:-top-33"
          >
            {({ label, name, values }, id) => (
              <>
                <span aria-hidden>{label}</span>
                <span id={id} className="sr-only">
                  {name},{" "}
                  {values === null
                    ? "Not known"
                    : names.map((what, at) => `${what} ${write(values[at] ?? 0)}`).join(", ")}
                </span>
              </>
            )}
          </Choices>
          <p aria-hidden className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {names.map((name, at) => (
              <span key={name} className="flex items-center gap-1.5">
                <span
                  className={`mark size-2.5 rounded-[3px] bg-on-sky ${looks[at === 0 ? 0 : 1].key}`}
                />
                {name}
              </span>
            ))}
          </p>
        </div>
      </div>
    </ChartFrame>
  )
}
