import type { Container } from "../container"
import { type Job, runJobs } from "./run-jobs"

/**
 * Bills come first: what is assumed on a card belongs on the bill that is made of it. Each does a
 * part that stays small, and finds the rest again in the next run.
 */
const jobs: readonly Job[] = [
  {
    name: "assume bills",
    run: async (use, context) => (await use.timeline.assumeBills({}, context)).settled > 0,
  },
  {
    name: "make card bills",
    run: async (use, context) => (await use.money.makeStatements({}, context)).made > 0,
  },
  {
    name: "clear what is over",
    run: async (use, context) => {
      await use.access.clearExpired({}, context)
      await use.settings.clearUndo({}, context)
      // Things are over by the clock, without anybody saving something.
      return true
    },
  },
]

/** What Cloudflare starts every half hour. Safe to run twice, and a run that is missed is caught up. */
export const lookAfterEverything = (use: Container): Promise<void> =>
  runJobs(jobs, use, () => use.readContext(use.clock.now()))

export { type Job, runJobs }
