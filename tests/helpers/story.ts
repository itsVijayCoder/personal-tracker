import { test as base } from "@playwright/test"
import { fixedNow } from "./clock"
import { emptyDatabase } from "./database"
import { goTo, type Stage } from "./signed-in"

interface Story {
  /** Where a test starts. */
  stage: Stage
  /** Errors in the console, refusals of the content policy among them, and failures in scripts. */
  problems: string[]
  freshStart: undefined
}

/** `test` with an empty app that is open, a clock that stands still, and no tolerance for errors. */
export const test = base.extend<Story>({
  stage: ["open", { option: true }],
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
    async ({ page, problems, stage }, run) => {
      const state = process.env.E2E_STATE ?? ""
      await emptyDatabase(state)
      await goTo(stage, page.context(), state)
      await page.clock.setFixedTime(fixedNow)
      problems.length = 0
      await run(undefined)
    },
    { auto: true },
  ],
})

/** The browser writes each refusal of the server into its console. Anything else is a fault. */
export function expectRefusals(problems: string[], ...statuses: number[]) {
  const said = statuses.map((status) => `status of ${status} `)
  const others = problems.splice(0).filter((line) => !said.some((one) => line.includes(one)))
  base.expect(others).toEqual([])
}

export { expect } from "@playwright/test"
