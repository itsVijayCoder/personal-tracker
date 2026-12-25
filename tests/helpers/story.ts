import { test as base } from "@playwright/test"
import { fixedNow } from "./clock"
import { emptyDatabase } from "./database"

interface Story {
  /** Errors in the console, refusals of the content policy among them, and failures in scripts. */
  problems: string[]
  freshStart: undefined
}

/** `test` with an empty database, a clock that stands still, and no tolerance for errors. */
export const test = base.extend<Story>({
  problems: async ({ page }, run) => {
    const problems: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text())
    })
    page.on("pageerror", (error) => problems.push(error.message))
    await run(problems)
    base.expect(problems).toEqual([])
  },
  freshStart: [
    async ({ page, problems }, run) => {
      emptyDatabase(process.env.E2E_STATE ?? "")
      await page.clock.setFixedTime(fixedNow)
      problems.length = 0
      await run(undefined)
    },
    { auto: true },
  ],
})

export { expect } from "@playwright/test"
