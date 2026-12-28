"use client"

import type { KeyboardEvent, PointerEvent } from "react"
import { useRef } from "react"
import { flushSync } from "react-dom"
import type { Paise } from "@/shared/money"
import { ChartFrame } from "./chart-frame"
import { barPath, heightsBetween, slotsOf } from "./chart-scale"
import { followFinger } from "./drag"
import { useRoom } from "./use-room"
import { useWriteAmount } from "./use-write-amount"

/** A day of the skyline. */
export interface SkylineDay {
  /** Null for a day to come, and for one before anything was known. */
  amount: Paise | null
  /** "Monday 21 December" */
  name: string
  /** Under the bars, for a few of them: "21 Dec". */
  label?: string
  /** It stands out while no other day is chosen. */
  isToday?: boolean
}

interface SkylineProps {
  /** What it shows, for a screen reader. */
  title: string
  days: readonly SkylineDay[]
  /** The place of the chosen day, or null for all of them. */
  value: number | null
  onChange: (day: number) => void
  /** What a screen reader says while no day is chosen. */
  whole: string
  /** An amount that stands across all days, with its name. */
  guide?: { amount: Paise; label: string } | undefined
}

/** The ground with the dates, what is free above the highest bar, and how low a bar may be. */
const ground = 26
const above = 14
const least = 4
const widest = 24
const gap = 2.6

const steps: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
}

/**
 * Days as bars under the sky. A finger drags through them, a tap or a key chooses one. A day that
 * nobody knows has nothing, and one without spending a dot, so that they never look the same.
 */
export function Skyline({ title, days, value, onChange, whole, guide }: SkylineProps) {
  const chart = useRef<HTMLDivElement>(null)
  const room = useRoom(chart)
  const write = useWriteAmount()

  const first = days.findIndex(({ amount }) => amount !== null)
  const last = days.findLastIndex(({ amount }) => amount !== null)
  const within = (day: number) => Math.min(last, Math.max(first, day))
  const inWords = ({ name, amount }: SkylineDay) =>
    amount === null ? name : `${name}, ${write(amount)}`
  const chosen = value === null ? undefined : days[value]

  const press = (event: PointerEvent<HTMLElement>) => {
    if (room === null || last < 0) return
    const { left } = event.currentTarget.getBoundingClientRect()
    const { under } = slotsOf(days.length, room)
    let shown = value
    const choose = (x: number, isHeld: boolean) => {
      const day = within(under(x - left))
      if (day === shown) return
      shown = day
      // Not on every phone. A tick for each day, as on a dial.
      if (isHeld && "vibrate" in navigator) navigator.vibrate(4)
      // In the same frame, so that the figure is never a day behind the finger.
      flushSync(() => {
        onChange(day)
      })
    }
    followFinger(event, {
      move: ({ x }) => {
        choose(x, true)
      },
      // It rests on the last day that was under the finger.
      drop: () => undefined,
      cancel: () => undefined,
      tap: (x) => {
        choose(x, false)
      },
    })
  }

  const pressKey = (event: KeyboardEvent) => {
    const { key } = event
    const by = steps[key]
    if ((by === undefined && key !== "Home" && key !== "End") || last < 0) return
    event.preventDefault()
    if (key === "Home") onChange(first)
    else if (key === "End" || value === null) onChange(last)
    else onChange(within(value + (by ?? 0)))
  }

  return (
    <ChartFrame
      title={title}
      table={{
        columns: ["Day", "Amount"],
        rows: days.flatMap(({ name, amount }) =>
          amount === null ? [] : [{ name, values: [amount] }],
        ),
      }}
    >
      <div
        ref={chart}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-orientation="horizontal"
        aria-valuemin={first + 1}
        aria-valuemax={last + 1}
        aria-valuenow={(value ?? last) + 1}
        aria-valuetext={chosen === undefined ? whole : inWords(chosen)}
        onKeyDown={pressKey}
        onPointerDown={press}
        className="relative h-37.5 cursor-ew-resize touch-pan-y -outline-offset-3 select-none [--ring:var(--on-sky)] wide:h-42.5"
      >
        {room !== null && <Bars {...{ days, value, guide, room, last }} />}
      </div>
    </ChartFrame>
  )
}

/** The ground of a skyline whose days are not known, or not yet, so that nothing jumps. */
export function EmptySkyline() {
  return (
    <div aria-hidden className="mark flex h-37.5 flex-col justify-end wide:h-42.5">
      <div className="h-6.5 bg-background" />
    </div>
  )
}

interface BarsProps extends Pick<SkylineProps, "days" | "value" | "guide"> {
  room: { width: number; height: number }
  /** The last day that is known. */
  last: number
}

function Bars({ days, value, guide, room, last }: BarsProps) {
  const foot = room.height - ground
  const { slot, middle } = slotsOf(days.length, room)
  const width = Math.min(widest, slot - gap)
  const top = heightsBetween(
    [guide?.amount ?? 0, ...days.map(({ amount }) => amount ?? 0)].map((one) => Math.max(0, one)),
    { foot, top: above },
  )
  const isOn = (at: number) => (value === null ? days[at]?.isToday === true : at === value)

  return (
    <svg aria-hidden className="mark block size-full overflow-visible">
      <rect y={foot} width={room.width} height={ground} className="fill-background" />
      {days.map(({ amount, name }, at) => {
        const on = isOn(at) ? { "data-on": true } : {}
        if (amount === null && at < last) return null
        if (amount !== null && amount > 0)
          return (
            <path
              key={name}
              {...on}
              data-slot="bar"
              d={barPath({
                ...{ middle: middle(at), width, foot },
                height: Math.max(least, foot - top(amount)),
              })}
              className="origin-bottom animate-grow fill-on-sky opacity-57 transition-opacity duration-(--time-press) [transform-box:fill-box] data-on:opacity-100"
              style={{ animationDelay: `calc(${at} * 12ms * var(--move))` }}
            />
          )
        return (
          <circle
            key={name}
            {...on}
            data-slot={amount === null ? "to-come" : "none"}
            cx={middle(at)}
            cy={foot - 5}
            r={1.5}
            className="fill-on-sky opacity-60 data-on:opacity-100 data-[slot=to-come]:opacity-28"
          />
        )
      })}
      {value !== null && (
        <path
          data-slot="pointer"
          d={`M${middle(value) - 5} ${foot + 7}l5-5 5 5z`}
          className="fill-foreground"
        />
      )}
      {guide && (
        <g data-slot="guide">
          <line
            x1={middle(0) - slot / 2}
            x2={middle(days.length - 1) + slot / 2}
            y1={top(guide.amount)}
            y2={top(guide.amount)}
            className="stroke-on-sky stroke-[1.5px] opacity-70 [stroke-dasharray:6_4]"
          />
          <text
            x={middle(days.length - 1) + slot / 2}
            y={top(guide.amount) - 6}
            textAnchor="end"
            className="fill-on-sky stroke-sky-bottom stroke-4 text-xs font-semibold [paint-order:stroke] [stroke-linejoin:round]"
          >
            {guide.label}
          </text>
        </g>
      )}
      {days.map(({ label }, at) =>
        label === undefined ? null : (
          <text
            key={label}
            x={at === 0 ? middle(0) - slot / 2 : middle(at)}
            y={room.height - 7}
            textAnchor={at === 0 ? "start" : "middle"}
            className="fill-muted-foreground text-xs"
          >
            {label}
          </text>
        ),
      )}
    </svg>
  )
}
