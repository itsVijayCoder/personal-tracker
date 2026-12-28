import Link from "next/link"
import type { ReactNode } from "react"
import type { Area } from "@/shared/area"
import { AreaDot } from "./area-dot"

/** Two beside each other, or one below the other when text is too large for that. */
export const GlanceTiles = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(8rem,50%-6px)),1fr))] gap-2.5">
    {children}
  </div>
)

interface GlanceTileProps {
  area: Area
  name: string
  /** Something small that shows how it went. The words say the same. */
  chart?: ReactNode
  value: ReactNode
  note: string
  href: string
}

/** One area of life in a tile: how it stands today, and the way there. */
export function GlanceTile({ area, name, chart, value, note, href }: GlanceTileProps) {
  return (
    <Link
      href={href}
      className="press edge @container flex min-h-26 min-w-0 flex-col rounded-2xl bg-card p-3.5 pt-3.25 shadow-box [--room:100cqw]"
    >
      <span className="flex min-h-6.5 flex-wrap items-center gap-x-1.75 text-sm font-semibold">
        <AreaDot area={area} isNamed={false} />
        {name}
        {chart !== undefined && <span className="ml-auto">{chart}</span>}
      </span>{" "}
      <span className="mt-auto block pt-2 font-display text-[1.4375rem] leading-tight font-semibold tracking-tight">
        {value}
      </span>{" "}
      <span className="mt-0.75 block text-xs leading-tight text-muted-foreground">{note}</span>
    </Link>
  )
}

const chart = { height: 26, step: 7.6, width: 5, least: 2 }

/** A bar for each of the last days. Today is the last one, and stands out. */
export function MiniBars({ values }: { values: readonly number[] }) {
  const most = Math.max(...values, 0)
  const wide = (values.length - 1) * chart.step + chart.width
  return (
    <svg aria-hidden width={wide} height={chart.height} className="mark block fill-money">
      {values.map((value, day) => {
        const height = Math.max(chart.least, most === 0 ? 0 : (value / most) * chart.height)
        return (
          <rect
            key={day}
            x={day * chart.step}
            y={chart.height - height}
            width={chart.width}
            height={height}
            rx={1.5}
            className={day === values.length - 1 ? "" : "opacity-40"}
          />
        )
      })}
    </svg>
  )
}
