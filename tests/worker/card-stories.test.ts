import { describe, expect, it } from "vitest"
import { runJob, shown, startOf, teller } from "../card-bills/play"
import { stories } from "../card-bills/stories"
import { moneyWorlds } from "./money-worlds"

/* Every row of the table of the rule for card bills, through the use cases. */

describe.each(moneyWorlds)("a card, in %s", (_, open) => {
  it.each(stories)("$name", async (story) => {
    const app = await open(startOf(story))
    const tell = teller(app)
    for (const step of story.steps) {
      const { promised, after } = await tell(step)
      expect(promised, "what the screen promises").toEqual(after)
    }
    expect(shown(await app.snapshot())).toEqual(story.ends)

    // The job stores what is shown already, and does nothing when it comes a second time.
    await runJob(app)
    expect(shown(await app.snapshot())).toEqual(story.ends)
    const revision = await app.revision()
    await runJob(app)
    expect(await app.revision()).toBe(revision)
    const guesses = (await app.rows("transactions")).filter(({ assumed }) => assumed)
    expect(guesses.map(({ amount }) => amount / 100).slice(-story.ends.assumed.length)).toEqual(
      expect.arrayContaining([...story.ends.assumed]),
    )
  })
})
