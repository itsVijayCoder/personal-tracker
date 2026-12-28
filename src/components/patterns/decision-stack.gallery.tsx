"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { DecisionStack } from "./decision-stack"
import type { Question } from "./swipe-card"

const now = (label: string) => ({ label, asks: false })

const questions: readonly Question[] = [
  {
    ...{ key: "salary", area: "money", title: "Salary was due yesterday" },
    text: "₹85,000 into Main bank. It counts once you say that it arrived.",
    yes: { label: "It arrived", asks: true },
    no: now("Not yet"),
  },
  {
    ...{ key: "weight", area: "health", title: "Time for your weekly weigh-in" },
    text: "Last entry was 78.4 kg, seven days ago.",
    yes: now("Log weight"),
    no: now("Skip this week"),
  },
  {
    ...{ key: "paper", area: "documents", title: "Car insurance ends in 12 days" },
    text: "Compare prices now, while there is still time to switch.",
    yes: now("Mark renewed"),
    no: now("Remind me 2 Jan"),
  },
  {
    ...{ key: "idea", area: "ideas", title: "Pocket weather station is due a second look" },
    text: "You parked it three weeks ago. Needs a case that keeps the rain out.",
    yes: now("Start it"),
    no: now("Park it again"),
  },
]

function Answered({ title, given }: { title: string; given: readonly Question[] }) {
  const [gone, setGone] = useState<readonly string[]>([])
  const last = gone.at(-1)
  return (
    <>
      <DecisionStack
        title={title}
        questions={given.filter(({ key }) => !gone.includes(key))}
        onAnswer={(key, side) => {
          if (given.find((one) => one.key === key)?.[side].asks) return
          setGone((all) => [...all, key])
        }}
      />
      {last !== undefined && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3 px-3"
          onClick={() => {
            setGone((all) => all.slice(0, -1))
          }}
        >
          Undo
        </Button>
      )}
    </>
  )
}

export const decisionStack: GalleryEntry = {
  name: "decision-stack",
  states: {
    "Four questions": () => <Answered title="Four" given={questions} />,
    "The last one": () => <Answered title="One" given={questions.slice(-1)} />,
    "Nothing to answer": () => <Answered title="None" given={[]} />,
  },
}
