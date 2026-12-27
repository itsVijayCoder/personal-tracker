import { expect, it } from "vitest"
import { factsOf } from "./facts-of"
import { plainCard } from "./plain-card"
import { stories } from "./stories"

it.each(stories)("the plain answer to: $name", (story) => {
  const { bank, card, assumed, left } = plainCard(factsOf(story))
  expect({ bank, card, assumed: assumed.map(({ amount }) => amount), left }).toEqual(story.ends)
})
