import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  type MoneySnapshot,
  project,
  safeToSpend,
  windowOf,
  withEntry,
} from "@/modules/timeline/domain"
import { addDays, addMonths, type DateKey, daysBetween } from "@/shared/date"
import {
  at,
  bank,
  card,
  entry,
  loan,
  ravi,
  savings,
  secondBank,
  secondCard,
} from "../fixtures/money"
import { today } from "../fixtures/timeline"
import { cases, time } from "./check-rows"
import { aWorld, counted, nextOn, plannedTo, withItems } from "./money-world"

const counts = (id: string | null) => counted.some((one) => one === id)

interface PlainMove {
  accountId: string
  toAccountId: string | null
  on: DateKey
  amount: number
}
/** A part of a bill, and who it leaves. */
interface PlainPart {
  payer: string
  on: DateKey
  amount: number
}
interface PlainBill {
  statement: DateKey
  due: DateKey
  end: DateKey
  payer: string
  /** The least that was owed on an evening since, had nothing been paid. */
  least: number
  paid: number
  /** Somebody is asked for it, so no night settles it. */
  waits: boolean
  /** A night took it as paid. */
  isSettled: boolean
}

const sumOf = (parts: readonly { amount: number }[]) =>
  parts.reduce((sum, { amount }) => sum + amount, 0)

/** Takes from the first parts until no more than this is left. */
function keepAtMost(parts: PlainPart[], most: number) {
  let over = sumOf(parts) - most
  for (const part of parts) {
    const taken = Math.max(0, Math.min(part.amount, over))
    part.amount -= taken
    over -= taken
  }
}

/** The bill that is out, from what somebody saw on the card. Null when nobody had looked by then. */
function firstBill({ cards, today }: MoneySnapshot, id: string, owed: number): PlainBill | null {
  const facts = cards.find(({ accountId }) => accountId === id)
  const out = facts?.bills.at(-1)
  const seen = facts?.looks.findLast(({ date }) => out && date <= out.statementDate)
  if (facts === undefined || out === undefined || seen === undefined) return null
  const paid = facts.days
    .filter(({ date }) => date > out.statementDate)
    .reduce((sum, one) => sum + one.paid, 0)
  return {
    ...{ statement: out.statementDate, due: out.dueDate, end: out.endsOn, payer: out.paidFromId },
    ...{ least: Math.max(0, Math.min(seen.owed, owed + paid)), paid },
    ...{ waits: out.reopened || paid > 0, isSettled: out.dueDate < today && !out.reopened },
  }
}

/**
 * What the accounts that count need for a card: all that they are planned to pay it, and what leaves
 * them for its bills besides. Found by living through the days with a few plain numbers.
 */
function plainAside(snapshot: MoneySnapshot, id: string, moves: readonly PlainMove[]): number {
  const { today, settings } = snapshot
  const { to } = windowOf(snapshot)
  const { account, balance = Number.NaN } =
    snapshot.accounts.find((one) => one.account.id === id) ?? {}
  if (account?.holder !== "me" || !account.card) throw new Error("no card")
  const { statementDay, dueDay, paidFromId } = account.card
  let owed = -balance
  let bill = firstBill(snapshot, id, owed)
  let nextStatement = bill?.end ?? nextOn(statementDay, addDays(today, -1))
  let wasSettled = false
  /** Nobody has to say first what became of a payment before. */
  let isSure = true
  let planned = 0
  const left: PlainPart[] = []
  /** What waits for a person, the oldest first. */
  let open: PlainPart[] = []
  const restOf = ({ least, paid }: PlainBill) => Math.max(0, Math.min(least - paid, owed))

  const last = addMonths(to, 3)
  for (let day = today; day <= last; day = addDays(day, 1)) {
    const ofToday = moves.filter(({ on }) => on === day)
    const payments = ofToday.filter(({ toAccountId }) => toAccountId === id)
    // The bill of today, or the one before it, was taken as paid. On its last day only its own counts.
    const isAsked =
      bill !== null && ((bill.isSettled && day > bill.due) || (wasSettled && day !== bill.end))
    for (const { amount } of payments.filter(({ accountId }) => counts(accountId))) {
      planned += amount
      owed -= amount
      const isPayment = !isAsked && (isSure || (bill !== null && !counts(bill.payer)))
      if (!isPayment) isSure = false
      else if (bill !== null) {
        bill.paid += amount
        bill.waits = true
      }
    }
    owed += sumOf(ofToday.filter(({ accountId }) => accountId === id))
    if (bill !== null) bill.least = Math.min(bill.least, Math.max(0, owed + bill.paid))
    for (const { amount } of payments.filter(({ accountId }) => !counts(accountId))) {
      // It helps only where another one that does not count pays, and only once.
      if (bill === null || isAsked || counts(bill.payer)) continue
      const paid = isSure && !bill.waits ? Math.min(amount, restOf(bill)) : 0
      owed -= paid
      bill.paid += paid
      bill.waits = true
    }

    if (bill !== null && !bill.isSettled && day === (bill.due < today ? today : bill.due)) {
      const own = { payer: bill.payer, on: day }
      if (bill.waits) {
        keepAtMost(open, Math.max(0, sumOf(open) - bill.paid))
        keepAtMost(open, restOf(bill))
        open.push({ ...own, amount: restOf(bill) - sumOf(open) })
      } else if (bill.least > 0) {
        left.push(...open, { ...own, amount: bill.least - sumOf(open) })
        open = []
        owed -= bill.least
        bill.isSettled = true
      }
    }
    if (day !== nextStatement) continue
    if (bill !== null && !bill.isSettled) keepAtMost(open, restOf(bill))
    if (counts(paidFromId)) open = open.filter(({ payer }) => counts(payer))
    wasSettled = bill?.isSettled ?? false
    nextStatement = addMonths(day, 1)
    bill = {
      ...{ statement: day, due: nextOn(dueDay, day), end: nextStatement, payer: paidFromId },
      ...{ least: Math.max(0, owed), paid: 0, waits: false, isSettled: false },
    }
  }
  const needed = [...left, ...open]
    .filter(({ payer }) => counts(payer))
    .filter(({ on }) => settings.cardsPaidFrom === "now" || on <= to)
  return planned + sumOf(needed)
}

/** The same rules as slowly and plainly as possible: every item is asked again on every day. */
function plainSum(snapshot: MoneySnapshot) {
  const { today, items, accounts, settings } = snapshot
  const { days, to } = windowOf(snapshot)
  const balanceOf = (id: string) =>
    accounts.find(({ account }) => account.id === id)?.balance ?? Number.NaN

  const datesOf = ({ startsOn, rule }: (typeof items)[number]["item"]): DateKey[] => {
    const day = Number(startsOn.slice(8))
    const later = [1, 2, 3].map((months) => addMonths(startsOn, months, day))
    return [startsOn, ...(rule.repeats === "once" ? [] : later)].filter((date) => date <= to)
  }
  const moves = items.flatMap(({ item }) =>
    datesOf(item).flatMap((due) => {
      const comesIn =
        item.entryKind === "in" || (counts(item.toAccountId) && !counts(item.accountId))
      // What a friend is to pay counts once somebody says that it is there, whatever its day.
      if (item.entryKind === "move" && item.accountId === ravi.id) return []
      if (comesIn && due <= today) return []
      return [{ ...item, on: due < today ? today : due }]
    }),
  )
  const total = (some: typeof moves) => some.reduce((sum, { amount }) => sum + amount, 0)

  const cards = [card.id, secondCard.id]
  const setAside = cards.map((id) => plainAside(snapshot, id, moves))

  const evenings = Array.from({ length: days }, (_, day) => {
    const evening = addDays(today, day)
    const soFar = moves.filter(({ on, toAccountId }) => {
      return on <= evening && !cards.some((id) => id === toAccountId)
    })
    const gained = total(
      soFar.filter(({ entryKind, accountId, toAccountId }) =>
        entryKind === "in" ? counts(accountId) : counts(toAccountId),
      ),
    )
    const lost = total(
      soFar.filter(({ entryKind, accountId }) => entryKind !== "in" && counts(accountId)),
    )
    return counted.reduce((sum, id) => sum + balanceOf(id), 0) + gained - lost
  })
  return Math.min(...evenings) - setAside.reduce((sum, one) => sum + one, 0) - settings.cushion
}

/** Who pays the card from now on, when that has changed while a bill was out. */
const anyPayer = fc.option(fc.constantFrom(bank.id, secondBank.id, savings.id))

const withPayer = (drawn: MoneySnapshot, payer: string | null): MoneySnapshot => ({
  ...drawn,
  accounts: drawn.accounts.map(({ account, ...state }) =>
    payer !== null && account.id === card.id && account.holder === "me" && account.card
      ? { ...state, account: { ...account, card: { ...account.card, paidFromId: payer } } }
      : { ...state, account },
  ),
})

describe("raw", () => {
  it.each(["now", "next"] as const)(
    "is the lowest evening less the cards and the cushion, as a plain sum finds it, %s",
    time,
    async (mode) => {
      await fc.assert(
        fc.property(aWorld(mode), anyPayer, ({ world: { snapshot: drawn } }, payer) => {
          const snapshot = withPayer(drawn, payer)
          expect(safeToSpend(snapshot).raw).toBe(plainSum(snapshot))
        }),
        { numRuns: cases },
      )
    },
  )

  it.each(["now", "next"] as const)(
    "is the same once a payment to a card that is planned today was made, whoever pays it, %s",
    time,
    async (mode) => {
      const payment = fc.record({
        from: fc.constantFrom(...counted, savings.id),
        amount: fc.oneof(fc.integer({ min: 1, max: 80 }), fc.integer({ min: 1, max: 6_000_00 })),
      })
      await fc.assert(
        fc.property(aWorld(mode), anyPayer, payment, ({ world }, payer, { from, amount }) => {
          const known = withPayer(world.snapshot, payer)
          // Nothing else is planned for the card, as what is over would come off that.
          const items = known.items.filter(({ item }) => item.toAccountId !== card.id)
          const snapshot = { ...known, items }
          const owed = -(
            snapshot.accounts.find(({ account }) => account.id === card.id)?.balance ?? 0
          )
          fc.pre(amount <= owed)
          const planned = withItems(snapshot, plannedTo(card.id, from, amount, today, "now"))
          const after = entry({
            ...{ id: "made", kind: "move", accountId: from, toAccountId: card.id },
            ...{ amount, date: today, enteredAt: at(25, 12) },
          })
          const [before, made] = [planned, withEntry(snapshot, { after })].map(
            (some) => safeToSpend(some).raw,
          )
          if (counts(from)) expect(before).toBe(made)
          // What is planned from elsewhere changes nothing before it is there.
          else expect(before).toBeLessThanOrEqual(made ?? Number.NaN)
        }),
        { numRuns: cases },
      )
    },
  )

  it.each(["now", "next"] as const)(
    "does not depend on the order of the items, %s",
    time,
    async (mode) => {
      await fc.assert(
        fc.property(aWorld(mode), ({ world: { snapshot }, draw }) => {
          // Small enough that a payment can be more than what is left of the loan.
          const accounts = snapshot.accounts.map((state) =>
            state.account.id === loan.id ? { ...state, balance: -draw.amount } : state,
          )
          const items = snapshot.items.toReversed()
          const { raw } = safeToSpend({ ...snapshot, accounts })
          expect(safeToSpend({ ...snapshot, accounts, items }).raw).toBe(raw)
        }),
        { numRuns: cases },
      )
    },
  )

  it("is never lower when cards wait for the next salary", time, async () => {
    await fc.assert(
      fc.property(aWorld("next"), ({ world: { snapshot } }) => {
        const settings = { ...snapshot.settings, cardsPaidFrom: "now" } as const
        const now = safeToSpend({ ...snapshot, settings }).raw
        expect(safeToSpend(snapshot).raw).toBeGreaterThanOrEqual(now)
      }),
      { numRuns: cases },
    )
  })
})

describe("the lines of the sum", () => {
  it.each(["now", "next"] as const)("add up to what is shown, %s", time, async (mode) => {
    await fc.assert(
      fc.property(aWorld(mode), ({ world: { snapshot } }) => {
        const { lines, amount } = safeToSpend(snapshot)
        expect(lines.reduce((sum, line) => sum + line.amount, 0)).toBe(amount)
      }),
      { numRuns: cases },
    )
  })
})

describe("what is left today", () => {
  const payers = [bank, secondBank, card, secondCard, savings, ravi].map(({ id }) => id)
  const purchase = fc.record({
    accountId: fc.constantFrom(...payers),
    amount: fc.oneof(fc.integer({ min: 1, max: 80 }), fc.integer({ min: 1, max: 6_000_00 })),
  })
  const purchases = fc.array(purchase, { minLength: 1, maxLength: 4 })
  /** What came back on a card today, before anything was bought. */
  const refund = fc.option(fc.integer({ min: 1, max: 6_000_00 }))

  it.each(["now", "next"] as const)(
    "falls by what is spent, whoever pays, %s",
    time,
    async (mode) => {
      await fc.assert(
        fc.property(aWorld(mode), purchases, refund, ({ world }, bought, back) => {
          const cameBack = { kind: "in", accountId: card.id, id: "refund", date: today } as const
          const known = { ...cameBack, amount: back ?? 0, enteredAt: at(25, 11) }
          const snapshot =
            back === null ? world.snapshot : withEntry(world.snapshot, { after: entry(known) })
          const spent = bought.reduce((sum, { amount }) => sum + amount, 0)
          const after = bought.reduce((so, one, index) => {
            const after = entry({
              ...one,
              id: `bought ${index}`,
              date: today,
              enteredAt: at(25, 12),
            })
            return withEntry(so, { after })
          }, snapshot)
          expect(safeToSpend(after).leftToday).toBe(safeToSpend(snapshot).leftToday - spent)
        }),
        { numRuns: cases },
      )
    },
  )
})

describe("what is set aside for a card", () => {
  /** Without what is known of it only after the window, or planned by somebody who does not count. */
  const inWindowOnly = (snapshot: MoneySnapshot): MoneySnapshot => {
    const { to } = windowOf(snapshot)
    const items = snapshot.items.filter(({ item: { accountId, toAccountId, startsOn } }) => {
      if (accountId !== card.id && toAccountId !== card.id) return true
      return startsOn <= to && (accountId === card.id || counts(accountId))
    })
    return { ...snapshot, items }
  }

  it.each(["now", "next"] as const)(
    "is what the horizon shows leaving for it, and never less than is owed now, %s",
    time,
    async (mode) => {
      await fc.assert(
        fc.property(aWorld(mode), anyPayer, ({ world: { snapshot: drawn } }, payer) => {
          const snapshot = inWindowOnly(withPayer(drawn, payer))
          const { setAside, window } = safeToSpend(snapshot)
          const until = mode === "next" ? window.to : addMonths(window.to, 3)
          const leaves = project(snapshot, daysBetween(today, until))
            .flatMap(({ movements }) => movements)
            .filter(({ effects }) => effects.some(({ accountId }) => accountId === card.id))
            .flatMap(({ effects }) => effects.filter(({ accountId }) => counts(accountId)))
            .reduce((sum, { amount }) => sum - amount, 0)
          const kept = setAside.find(({ cardId }) => cardId === card.id)?.amount ?? 0
          expect(kept).toBe(leaves)

          const { cards, accounts } = snapshot
          const facts = cards.find(({ accountId }) => accountId === card.id)
          const now = accounts.find(({ account }) => account.id === card.id)
          const own = now?.account.holder === "me" ? now.account.card?.paidFromId : undefined
          const isAllHere =
            counts(own ?? "") && facts?.bills.every((bill) => counts(bill.paidFromId))
          if (mode === "now" && isAllHere) {
            expect(kept).toBeGreaterThanOrEqual(-(now?.balance ?? Number.NaN))
          }
        }),
        { numRuns: cases },
      )
    },
  )
})
