import * as fc from "fast-check"
import { expect, it } from "vitest"
import { addDays, type DateKey } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import { categoryOf, itemRow } from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { everyPageOpens } from "../helpers/every-page"
import { openMoney } from "../memory/money-app"
import { cases } from "../properties/check-rows"
import { nobodyActs, screensAgree } from "./agree"
import { anyHousehold, sendFor, today, untilStored } from "./households"

/** 200 while working. The gate asks for thirty times the cases. */
const histories = Math.max(200, Math.ceil(cases / 60))
const parts = [1, 2]
const each = Math.ceil(histories / parts.length)

const dayOf = (date: DateKey) => Number(date.slice(8))
/** A salary that is due on one of the next days, or none. The slow month knows no later start. */
const payday = fc.option(
  fc
    .integer({ min: 1, max: 28 })
    .map((days) => addDays(today, days))
    .filter((date) => dayOf(date) <= 28),
  { freq: 5 },
)
const quiet = fc.integer({ min: 1, max: 12 })

it.for(parts)(
  "Income, Spending, Plan and Accounts agree, whatever somebody does (%i)",
  { timeout: 20_000 + each * 400 },
  async (_, { annotate }) => {
    let [stored, taken, compared] = [0, 0, 0]
    await fc.assert(
      fc.property(anyHousehold, payday, quiet, async ({ start, steps }, due, days) => {
        const day = due === null ? 1 : dayOf(due)
        const app = await openMoney({
          ...start,
          settings: [settingsRow({ trackingSince: "2026-12-10" })],
          items: [
            ...(start.items ?? []),
            ...(due === null
              ? []
              : [
                  itemRow("Salary", {
                    ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: due },
                    ...{ amount: 30_000_00, categoryId: categoryOf("Salary").id },
                    rule: { repeats: "month", every: 1, day },
                  }),
                ]),
          ],
        })
        app.clock.today = today
        const agree = async () => {
          await screensAgree(app, day)
          await everyPageOpens(app)
        }
        await runJob(app)
        await agree()
        const done: string[] = []
        const act = async (one: Parameters<typeof sendFor>[1], shares: readonly number[]) => {
          const sent = await sendFor(app, one, done)
          const changeId = sent && (await untilStored(sent.send, shares))?.changeId
          if (!changeId) return
          stored++
          done.push(changeId)
          await agree()
        }
        for (const step of steps) {
          app.clock.now += 60_000
          if (step.step === "days") {
            app.clock.now += step.days * 86_400_000
            app.clock.today = addDays(app.clock.today, step.days)
            await runJob(app)
            await agree()
          } else if (step.step === "two") {
            for (const one of step.acts) await act(one, step.answers[0].shares)
          } else {
            await act(step.act, step.answer.shares)
            const changeId = step.undone ? done.pop() : undefined
            if (changeId === undefined) continue
            const undo = await untilStored(
              (fromGoals) => app.undo({ changeId, ...(fromGoals && { fromGoals }) }),
              step.then.shares,
            )
            if (undo !== null) taken++
            await agree()
          }
        }
        compared += await nobodyActs(app, days)
        await agree()
      }),
      { numRuns: each },
    )
    await annotate(JSON.stringify({ stored, taken, compared }))
    // Without these it would say little.
    expect(stored).toBeGreaterThan(each)
    expect(taken).toBeGreaterThan(each / 4)
    expect(compared).toBeGreaterThan(each)
  },
)
