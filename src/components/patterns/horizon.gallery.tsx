"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import type { Area } from "@/shared/area"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { Horizon } from "./horizon"

const labels: Partial<Record<number, string>> = {
  0: "Today",
  7: "1 Jan",
  14: "8 Jan",
  21: "15 Jan",
  28: "22 Jan",
}

interface Example {
  /** Rupees at the end of a day, until the next one that is named. */
  steps: Partial<Record<number, number>>
  /** What is waited for on top. */
  awaited?: number
  dots?: Partial<Record<number, readonly Area[]>>
  sky?: number
}

function Example({ steps, awaited = 0, dots = {}, sky = 0 }: Example) {
  const [day, setDay] = useState(0)
  const [hasMoved, setMoved] = useState(false)
  const days = Array.from({ length: 31 }, (_, at) => {
    const lastStep = Math.max(
      ...Object.keys(steps)
        .map(Number)
        .filter((step) => step <= at),
    )
    const amount = steps[lastStep] ?? 0
    return {
      amount: rupees(amount),
      withAwaited: rupees(amount + awaited),
      sky: at === 0 ? sky : Math.min(1, Math.max(0, 1 - (amount / 10_000 - 1.75) / 1.5)),
      name: `Day ${String(at)}, ${String(amount)} rupees`,
      ...(labels[at] !== undefined && { label: labels[at] }),
      ...(dots[at] && { dots: dots[at] }),
    }
  })
  return (
    <Horizon
      title="An example"
      days={days}
      value={day}
      onChange={(to) => {
        setDay(to)
        setMoved(true)
      }}
      guide={{ amount: rupees(10_000), label: "Your ₹10,000 cushion" }}
      hint="Drag to look ahead"
      isHintShown={!hasMoved}
    >
      <p>{day === 0 ? "At rest" : `Day ${String(day)}`}</p>
      <p>
        <Amount size="figure" value={days[day]?.amount ?? 0} />
      </p>
      <p>A few words about it</p>
    </Horizon>
  )
}

export const horizon: GalleryEntry = {
  name: "horizon",
  states: {
    Clear: () => (
      <Example
        steps={{ 0: 41_361, 3: 40_712, 4: 32_394, 6: 1_12_394, 11: 90_394, 14: 84_474 }}
        dots={{ 9: ["health"], 18: ["documents", "ideas"] }}
      />
    ),
    "Tight, with money that is waited for": () => (
      <Example steps={{ 0: 12_000, 5: 9_000 }} awaited={20_000} sky={1} />
    ),
    "Below zero": () => <Example steps={{ 0: 9_000, 2: -5_000, 6: 30_000 }} sky={0.5} />,
    "Nothing at all": () => <Example steps={{ 0: 0 }} />,
  },
}
