import * as fc from "fast-check"
import { expect, it } from "vitest"
import { openOccurrences, repeatingIn } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  categoryOf,
  checkRow,
  formOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { openMoney } from "../memory/money-app"
import { cases, time } from "./check-rows"

/*
 * A bill of every month that gets another day again and again, while its dates are paid early, skipped
 * or said not to have gone out. What was said of a date holds for it, whichever item has it then: one
 * that is settled never comes again, and one that has not gone out waits for a person. What the form
 * opens with can always be saved, and leaves every day before the one that it shows.
 */

const rule = (day: number) => ({ repeats: "month", every: 1, day }) as const
const steps = fc.record({
  wait: fc.constantFrom(0, 0, 0, 1, 4, 20),
  does: fc.constantFrom(
    "pay",
    "skip",
    "not yet",
    "another day",
    "another day",
    "another amount",
    "another name",
  ),
  day: fc.constantFrom(1, 5, 12, 28),
  /** Whether it begins with the first such day, or with the one after that. */
  isLater: fc.constantFrom(false, false, false, true),
  /** How many open dates before it are left open when one is paid or skipped. */
  ahead: fc.constantFrom(0, 0, 1, 2),
})

it("what was said of a date of a bill holds, whatever day it has in between", time, async () => {
  const seen = new Map<string, number>()
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  await fc.assert(
    fc.property(
      fc.array(steps, { minLength: 4, maxLength: 12, size: "max" }),
      async (household) => {
        const app = await openMoney({
          accountTypes: startTypes,
          accounts: [accountRow("Main bank")],
          balanceChecks: [checkRow("Main bank", 500_000_00)],
          categories: startCategories,
          items: [
            itemRow("Rent", {
              startsOn: "2026-12-28",
              rule: rule(28),
              categoryId: categoryOf("House").id,
            }),
          ],
        })
        const story: string[] = []
        for (const { wait, does, day, isLater, ahead: left } of household) {
          app.clock.today = addDays(app.clock.today, wait)
          app.clock.now += wait * 86_400_000 + 60_000
          await runJob(app)
          const now = app.clock.today
          const last = (await app.rows("items")).find(({ endsOn }) => endsOn === null)
          const openNow = async () =>
            (await app.snapshot()).items
              .flatMap((state) =>
                openOccurrences(state, now, addDays(now, 500)).map(
                  ({ due }) => [state, due] as const,
                ),
              )
              .toSorted(([, one], [, two]) => one.localeCompare(two))
          const amounts = async () =>
            (await openNow()).map(([{ item }, due]) => [due, item.amount] as const)
          const first = (await openNow())[left]
          const shown = repeatingIn(await app.snapshot())[0]?.changesOn
          if (last === undefined || first === undefined || !shown) throw new Error("no bill")
          const [{ item }, date] = first
          const settle = (result: "paid" | "skipped" | "reopened") =>
            app.settle({ itemId: item.id, date, result })
          const change = (part: object, startsOn: DateKey) =>
            app.saveItem({ ...formOf(last, startsOn), ...part })
          const sameMonth = addMonths(now, 0, day)
          const next = sameMonth > now ? sameMonth : addMonths(now, 1, day)
          try {
            if (does === "pay") await settle("paid")
            if (does === "skip") await settle("skipped")
            if (does === "not yet") {
              await settle("paid")
              const paid = (await app.rows("transactions")).at(-1)
              if (paid) await app.removeEntry({ ...paid, bill: "reopened" })
            }
            if (does === "another day") {
              await change({ rule: rule(day) }, isLater ? addMonths(next, 1, day) : next)
            }
            if (does === "another amount" || does === "another name") {
              const amount = last.amount + (does === "another name" ? 0 : 100_00)
              const before = await amounts()
              await change({ amount, name: `Rent of ${now}` }, shown)
              if (before[0] && before[0][0] < shown) count("an open day before it")
              expect(await amounts(), story.join("\n")).toEqual(
                before.map(([due, was]) => [due, due < shown ? was : amount]),
              )
            }
          } catch (error) {
            if (!(error instanceof AppError) || /^another (name|amount)/.test(does)) throw error
            count(`refused: ${does}: ${error.message}`)
            continue
          }
          count(does)
          if (left > 0 && ["pay", "skip"].includes(does)) count("a later day first")
          story.push(`${now} ${does} ${String(day)} ${date}`)

          const said = new Map(
            (await app.rows("settlements")).map((row) => [row.date, row.result] as const),
          )
          const ahead = (await app.snapshot()).items.flatMap((state) =>
            openOccurrences(state, now, addDays(now, 500)),
          )
          const words = story.join("\n")
          for (const { due, reopened } of ahead) {
            const waits = said.get(due) === "reopened"
            expect(waits || !said.has(due), `${due} comes again\n${words}`).toBe(true)
            expect(reopened, `${due} waits\n${words}`).toBe(waits)
          }
        }
      },
    ),
    { numRuns: Math.ceil(cases / 10) },
  )
  if (cases < 2_000) return
  const all = ["pay", "skip", "not yet", "another day", "another amount", "another name"]
  for (const what of [...all, "a later day first", "an open day before it"])
    expect(seen.get(what), what).toBeGreaterThan(20)
})
