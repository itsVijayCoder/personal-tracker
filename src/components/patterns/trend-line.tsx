"use client"

import { useRef } from "react"
import type { Paise } from "@/shared/money"
import { ChartFrame } from "./chart-frame"
import { heightsBetween, type Room } from "./chart-scale"
import { useRoom } from "./use-room"

/** What there was at one time. */
export interface TrendPoint {
  /** "End of November" */
  name: string
  /** Under the line, for some of them: "Nov". */
  label?: string
  /** Where it stands, from 0 to 1. All are equally far apart unless told otherwise. */
  at?: number
  /** Null where nobody knows it. */
  value: Paise | null
}

type Step = Required<Pick<TrendPoint, "at" | "value">>

interface TrendLineProps {
  /** What it shows, for a screen reader. */
  title: string
  points: readonly TrendPoint[]
  /** Each change between the points, for something that stays as it is until the next one. */
  steps?: readonly Step[]
}

/** What is free at the sides, above the highest value and below the lowest. */
const side = 7
const above = 14
const below = 30
/** The most that half a label takes. */
const half = 16

/** How something went over time, up to now. The line begins where something is known. */
export function TrendLine({ title, points, steps }: TrendLineProps) {
  const chart = useRef<HTMLDivElement>(null)
  const room = useRoom(chart)
  return (
    <ChartFrame
      title={title}
      table={{
        columns: ["When", "Amount"],
        rows: points.map(({ name, value }) => ({ name, values: [value] })),
      }}
    >
      <div ref={chart} className="h-33">
        {room !== null && <Line {...{ points, steps, room }} />}
      </div>
    </ChartFrame>
  )
}

interface LineProps {
  points: readonly TrendPoint[]
  steps: readonly Step[] | undefined
  room: Room
}

function Line({ points, steps, room: { width, height } }: LineProps) {
  const last = points.length - 1
  const x = (at: number) => side + at * (width - 2 * side)
  const placed = points.map((point, index) => ({ at: last === 0 ? 1 : index / last, ...point }))
  const known = (steps ?? placed).flatMap(({ at, value }) => (value === null ? [] : { at, value }))
  const values = known.map(({ value }) => value)
  const top = heightsBetween(values, { foot: height - below, top: above })
  const [first, latest] = [known[0], known.at(-1)]
  const end = latest && { at: steps === undefined ? latest.at : 1, value: latest.value }
  const [start, ...rest] = known.map(({ at, value }) => ({ x: x(at), y: top(value) }))
  const path =
    start &&
    `M${start.x} ${start.y}` +
      (steps === undefined
        ? rest.map((to) => `L${to.x} ${to.y}`).join("")
        : `${rest.map((to) => `H${to.x}V${to.y}`).join("")}H${x(1)}`)

  return (
    <svg aria-hidden className="mark block size-full">
      {first !== undefined && end !== undefined && first.at < end.at && (
        <>
          <path
            d={`${path}L${x(end.at)} ${top(0)}L${x(first.at)} ${top(0)}Z`}
            className="fill-money opacity-14"
          />
          <path
            data-slot="line"
            d={path}
            className="fill-none stroke-money stroke-[2.5px] [stroke-linejoin:round]"
          />
        </>
      )}
      {values.some((value) => value < 0) && (
        <line
          data-slot="zero"
          x2={width}
          y1={top(0)}
          y2={top(0)}
          className="stroke-muted-foreground stroke-1"
        />
      )}
      {end !== undefined && (
        <circle
          data-slot="end"
          cx={x(end.at)}
          cy={top(end.value)}
          r={5}
          className="fill-money stroke-card stroke-2"
        />
      )}
      {placed.map(({ label, at }) => {
        if (label === undefined) return null
        // None is cut off at a side, where only half of it would have room.
        const from = x(at) < half ? "start" : x(at) > width - half ? "end" : "middle"
        return (
          <text
            key={label}
            x={from === "start" ? 0 : from === "end" ? width : x(at)}
            y={height - 6}
            textAnchor={from}
            className="fill-muted-foreground text-xs"
          >
            {label}
          </text>
        )
      })}
    </svg>
  )
}
