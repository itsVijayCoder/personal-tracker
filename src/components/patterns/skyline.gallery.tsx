"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { EmptySkyline, Skyline } from "./skyline"

interface Example {
  /** Rupees of each day, null where nobody knows them. */
  amounts: readonly (number | null)[]
  usual?: number
  chosen?: number
  isOver?: boolean
}

const none = (count: number) => Array<null>(count).fill(null)
const usual = [
  ...[0, 1520, 660, 640, 230, 2560, 1690, 650, 620, 980, 0, 720, 410, 790, 180, 520, 930],
  ...[290, 480, 200, 730, 550, 90, 640, 760, 260],
]

function Example({ amounts, usual: day, chosen: first = -1, isOver = false }: Example) {
  const [chosen, setChosen] = useState(first < 0 ? null : first)
  return (
    <div className="mark bg-linear-to-b from-sky-top to-sky-bottom to-88%">
      <Skyline
        title="An example"
        days={amounts.map((amount, at) => ({
          amount: amount === null ? null : rupees(amount),
          name: `Day ${String(at + 1)}`,
          isToday: !isOver && amount !== null && amounts[at + 1] === null,
          ...(at % 7 === 0 && { label: `${String(at + 1)} Dec` }),
        }))}
        value={chosen}
        onChange={setChosen}
        whole="Whole month"
        guide={day === undefined ? undefined : { amount: rupees(day), label: `Usual day ₹${day}` }}
      />
    </div>
  )
}

export const skyline: GalleryEntry = {
  name: "skyline",
  states: {
    "A month so far": () => <Example amounts={[...usual, ...none(5)]} usual={630} />,
    "A chosen day": () => <Example amounts={[...usual, ...none(5)]} usual={630} chosen={21} />,
    "A month that is over": () => (
      <Example amounts={[...usual, 300, 0, 0, 800, 120]} usual={620} isOver />
    ),
    "Known since the 10th": () => (
      <Example amounts={[...none(9), ...usual.slice(9), ...none(5)]} usual={530} />
    ),
    "A day a hundred times larger": () => (
      <Example amounts={[...usual.slice(0, 20), 90_000, ...none(10)]} usual={4_900} />
    ),
    "Its first day": () => <Example amounts={[450, ...none(30)]} />,
    "Not known": () => (
      <div className="mark bg-linear-to-b from-sky-top to-sky-bottom to-88%">
        <EmptySkyline />
      </div>
    ),
    "Nothing spent": () => <Example amounts={[...Array<number>(12).fill(0), ...none(19)]} />,
  },
}
