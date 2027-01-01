"use client"

import { cn } from "cn"
import Link from "next/link"
import type { CSSProperties, ReactNode } from "react"
import { MoreButton } from "./more-button"

interface SkyHeaderProps {
  title: string
  /** The pages of this place. The first one has the address of the place itself. */
  views: readonly { name: string; href: string }[]
  /** The address of the one that is open. */
  current: string
  /** The figure and its words. */
  children: ReactNode
  /** From edge to edge at the foot. Without one, what comes next stands a little into the sky. */
  chart?: ReactNode
  /** From 0 for a clear sky to 1, where the figure says that money is tight. */
  warmth?: number
}

const warmthOf = (warmth: number) => ({ "--warmth": warmth }) as CSSProperties

/** The sky at the top of a place that has a figure and more than one page. */
export function SkyHeader({ title, views, current, children, chart, warmth }: SkyHeaderProps) {
  const open = views.findIndex(({ href }) => href === current)
  return (
    <header
      className={cn(
        "relative isolate overflow-hidden text-on-sky [--ring:var(--on-sky)]",
        chart === undefined && "-mb-7 pb-10",
      )}
    >
      <title>{`${open > 0 ? views[open]?.name : title} · Personal tracker`}</title>
      <div
        data-slot="sky"
        aria-hidden
        {...(warmth !== undefined && { style: warmthOf(warmth) })}
        className="mark sky absolute inset-0 -z-10"
      />
      <div className="pt-(--page-top) pr-(--page-right) pl-(--page-left)">
        <div className="mb-3 flex min-h-11 items-center gap-3">
          <h1 className="min-w-0 flex-1 font-display text-3xl wrap-anywhere">{title}</h1>
          <MoreButton variant="glass" />
        </div>
        <nav aria-label={title} className="edge flex max-w-105 flex-wrap rounded-md bg-glass p-1">
          {views.map(({ name, href }) => (
            <Link
              key={href}
              href={href}
              {...(href === current && { "aria-current": "page" })}
              className="grid min-h-11 min-w-fit flex-1 place-items-center rounded-sm px-2 text-sm font-semibold text-foreground aria-[current=page]:edge aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
            >
              {name}
            </Link>
          ))}
        </nav>
        <div className="mt-4 min-h-26">{children}</div>
      </div>
      {chart}
    </header>
  )
}
