import { invariant } from "../../src/shared/invariant"
import { billsOf, dayOf, type PlainEntry, type PlainFacts } from "./plain-card"
import type { Step, Story } from "./stories"

const kinds = {
  buy: "bought",
  refund: "came back",
  pay: "was paid to it",
  other: "was paid to it",
} as const
const known = { isForElse: false, isInCheck: false, isInBankCheck: false, leftOutOf: null }

/** What is true once a story is over, whatever way led to it. The jobs in it say nothing. */
export function factsOf({
  start,
  terms = { statementDay: 20, dueDay: 8 },
  checks = [],
  steps,
}: Omit<Story, "name" | "ends">): PlainFacts {
  let today: PlainFacts["today"] = "2027-01-12"
  let typed = 10
  const entries = new Map<string, PlainEntry>()
  entries.set("shoes", { what: "bought", amount: 3_000, day: "2026-12-10", typed: 1, ...known })
  const confirmed = new Map<string, PlainFacts["checks"][number]>()
  if (start?.card?.billed !== undefined) {
    const { billed: amount, date: typedOn } = start.card
    confirmed.set("2026-12-20", { day: "2026-12-20", amount, typed: 0, typedOn })
  }
  const notOut: PlainFacts["today"][] = []
  const held = [{ from: "2026-01-01" as PlainFacts["today"], isPaidByBank: true, ...terms }]
  const last = () => held.at(-1) ?? { ...terms, from: today, isPaidByBank: true }
  const entryCalled = (name: string) => {
    const entry = entries.get(name)
    invariant(entry !== undefined, `nothing is called ${name}`)
    return entry
  }
  /** Whether two entries are in the time of one bill, by their days on the card as seen today. */
  const isSameBill = (...both: readonly PlainEntry[]) => {
    const days = both.map((entry) => dayOf(entry, { confirmed: [...confirmed.values()] }))
    return billsOf({ terms: held, today }, "2026-10-01").some(({ day, end }) =>
      days.every((date) => date > day && date <= end),
    )
  }

  const take = (step: Step) => {
    typed += 1
    if ("on" in step) today = step.on
    else if ("type" in step) {
      const { type, amount, date: day, name, checked } = step
      entries.set(name, {
        ...{ what: kinds[type], amount, day, typed, ...known, isForElse: type === "other" },
        ...{ isInCheck: checked?.card === true, isInBankCheck: checked?.bank === true },
      })
    } else if ("fix" in step) {
      const before = entryCalled(step.fix)
      const { amount = before.amount, date: day = before.day, forBill } = step
      // On another day it counts as if it had just been typed, and no statement has left it out.
      const moved = day === before.day ? {} : { ...known, typed }
      const isKept = day === before.day || isSameBill(before, { ...before, ...moved, day })
      const isForElse = forBill === undefined ? isKept && before.isForElse : !forBill
      const isFromElse = before.isFromElse === true || step.from === "other"
      entries.set(step.fix, { ...before, ...moved, amount, day, isForElse, isFromElse })
    } else if ("remove" in step) entries.delete(step.remove)
    else if ("notOut" in step) notOut.push(step.notOut)
    else if ("terms" in step) held.push({ ...last(), ...step.terms, from: today })
    else if ("payer" in step) held.push({ ...last(), from: today, isPaidByBank: step.payer })
    else if ("bankHolds" in step) {
      bank = { day: today, amount: step.bankHolds, typed, typedOn: today }
    } else if ("check" in step) dayChecks.push({ ...step.check, typed, typedOn: today })
    else if ("statement" in step) {
      const { statement: day, amount, later = [] } = step
      confirmed.set(day, { day, amount, typed, typedOn: today })
      for (const name of later) entries.set(name, { ...entryCalled(name), leftOutOf: day })
    }
  }
  const dayChecks: PlainFacts["checks"][number][] = []
  const opened = start?.bank ?? "2026-12-20"
  let bank: PlainFacts["bank"] = { day: opened, amount: 20_000, typed: 0, typedOn: opened }
  steps.forEach(take)

  const card = start?.card ?? { date: "2026-11-01", owed: 0 }
  return {
    ...{ today, terms: held, notOut },
    entries: [...entries.values()],
    checks: [
      { day: card.date, amount: card.owed, typed: 0, typedOn: card.date },
      ...checks.map(({ date: day, owed: amount }, index) => ({
        ...{ day, amount, typed: 2 + index, typedOn: day },
      })),
      ...dayChecks,
    ],
    confirmed: [...confirmed.values()],
    bank,
  }
}
