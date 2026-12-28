"use client"

import { useRef } from "react"
import type { Paise } from "@/shared/money"
import { ChartFrame } from "./chart-frame"
import { heightsBetween } from "./chart-scale"
import { useRoom } from "./use-room"

/** What there was at one time. */
export interface TrendPoint {
  /** "End of November" */
  name: string
  /** Under the line, for some of them: "Nov". */
  label?: string
  /** Null where nobody knows it. */
  value: Paise | null
}

interface TrendLineProps {
  /** What it shows, for a screen reader. */
  title: string
  points: readonly TrendPoint[]
}

/** What is free at the sides, above the highest value and below the lowest. */
const side = 7
const above = 14
const below = 30

/** How something went over time, up to now. The line begins where something is known. */
export function TrendLine({ title, points }: TrendLineProps) {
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
        {room !== null && <Line {...{ points, room }} />}
      </div>
    </ChartFrame>
  )
}

function Line({
  points,
  room: { width, height },
}: {
  points: readonly TrendPoint[]
  room: { width: number; height: number }
}) {
  const last = points.length - 1
  const x = (at: number) => (last === 0 ? width - side : side + (at * (width - 2 * side)) / last)
  const known = points.flatMap(({ value }, at) => (value === null ? [] : [{ at, value }]))
  const values = known.map(({ value }) => value)
  const top = heightsBetween(values, { foot: height - below, top: above })
  const path = known.map(({ at, value }) => `${x(at)} ${top(value)}`).join("L")
  const [first, end] = [known[0], known.at(-1)]

  return (
    <svg aria-hidden className="mark block size-full">
      {first !== undefined && end !== undefined && first !== end && (
        <>
          <path
            d={`M${path}L${x(end.at)} ${top(0)}L${x(first.at)} ${top(0)}Z`}
            className="fill-money opacity-14"
          />
          <path
            data-slot="line"
            d={`M${path}`}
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
      {points.map(({ label }, at) =>
        label === undefined ? null : (
          <text
            key={label}
            x={at === 0 ? 0 : at === last ? width : x(at)}
            y={height - 6}
            textAnchor={at === 0 ? "start" : at === last ? "end" : "middle"}
            className="fill-muted-foreground text-xs"
          >
            {label}
          </text>
        ),
      )}
    </svg>
  )
}
