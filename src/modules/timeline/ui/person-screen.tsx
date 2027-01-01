"use client"

import type { MoneyLists } from "@/modules/money/domain"
import { OnePage } from "@/modules/money/ui"
import { OnePerson } from "./later"

function find(lists: MoneyLists, id: string) {
  const person = lists.people.find((one) => one.id === id)
  if (person === undefined) return null
  const content = <OnePerson key={id} {...{ person, lists }} />
  return { name: person.name, icon: "person" as const, content }
}

const missing = { text: "Nobody is here by that name.", href: "/money/plan", label: "Back to Plan" }

/** What is open with one person, what is planned about it and every entry. */
export const PersonScreen = () => (
  <OnePage title="Person" back="/money/plan" {...{ find, missing }} />
)
