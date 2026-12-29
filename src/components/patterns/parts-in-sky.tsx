"use client"

import { Amount } from "./amount"
import { type Part, PartKey, SplitBar } from "./split-bar"

interface PartsInSkyProps {
  /** What the bar is about, for a screen reader. */
  label: string
  /** Their values are amounts. */
  parts: readonly Part[]
}

/** What the figure in the sky is part of: one tall bar, and each part by its name and amount. */
export function PartsInSky({ label, parts }: PartsInSkyProps) {
  return (
    <div className="max-w-155 pt-3 pr-(--page-right) pb-5 pl-(--page-left)">
      {parts.some(({ value }) => value > 0) && <SplitBar {...{ label, parts }} isTall />}
      <ul className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,34%)),1fr))] gap-x-3.5 gap-y-1.5 text-sm font-medium">
        {parts.map(({ key, label, value, colour }) => (
          <li key={key} className="flex items-center gap-2">
            <PartKey colour={colour} />
            <span>
              {label} <Amount value={value} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
