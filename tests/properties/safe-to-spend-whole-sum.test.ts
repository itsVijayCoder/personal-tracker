import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { type MoneySnapshot, safeToSpend, windowOf, withEntry } from "@/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "@/shared/date"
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

interface PlainBill {
  statement: DateKey
  due: DateKey
  payer: string
  left: number
}

/** What is on each bill of a card with all that is planned on it: the one that is out comes first. */
function billsIn(
  { today, accounts, cards }: MoneySnapshot,
  id: string,
  moves: readonly { accountId: string; on: DateKey; amount: number }[],
): { bills: PlainBill[]; isOut: boolean; waits: boolean } {
  const { account, balance = Number.NaN } = accounts.find((one) => one.account.id === id) ?? {}
  if (account?.holder !== "me" || !account.card) throw new Error("no card")
  const { statementDay, dueDay, paidFromId } = account.card
  const facts = cards.find(({ accountId }) => accountId === id)
  const out = facts?.bills.at(-1)
  const billed = facts?.looks.findLast(({ date }) => out && date <= out.statementDate)?.owed ?? 0
  const paid = (facts?.days ?? [])
    .filter(({ date }) => out && date > out.statementDate)
    .reduce((sum, one) => sum + one.paid, 0)
  const onBill = Math.max(0, Math.min(billed - paid, -balance))

  const waits = out !== undefined && (out.dueDate < today || out.reopened || paid > 0)
  const bills = out
    ? [{ statement: out.statementDate, due: out.dueDate, payer: out.paidFromId, left: onBill }]
    : []
  const charges = moves.filter(({ accountId }) => accountId === id)
  let growing = -balance - onBill
  let from: DateKey = "2000-01-01"
  let statement = out?.endsOn ?? nextOn(statementDay, addDays(today, -1))
  for (let month = 0; month < 4; month++) {
    const onIt = charges.filter(({ on }) => on > from && on <= statement)
    growing = onIt.reduce((sum, { amount }) => sum + amount, growing)
    bills.push({
      ...{ statement, due: nextOn(dueDay, statement) },
      ...{ payer: paidFromId, left: Math.max(0, growing) },
    })
    // What a card has in credit waits for the next one.
    growing = Math.min(0, growing)
    from = statement
    statement = addMonths(statement, 1)
  }
  return { bills, isOut: out !== undefined, waits }
}

/**
 * What the accounts that count need for a card, found by going through the days. On each the bill of
 * that day is paid, or takes over what was left of the one before.
 */
function plainAside(
  snapshot: MoneySnapshot,
  id: string,
  moves: readonly { accountId: string; toAccountId: string | null; on: DateKey; amount: number }[],
): number {
  const { today, settings } = snapshot
  const { days, to } = windowOf(snapshot)
  const { bills, isOut, ...first } = billsIn(snapshot, id, moves)
  const need = bills
    .filter(({ payer }) => counts(payer))
    .filter(({ due }) => settings.cardsPaidFrom === "now" || due <= to)
    .reduce((sum, { left }) => sum + left, 0)

  let waits = first.waits
  let later = [...bills]
  let isPaid = false
  let out: { due: DateKey; parts: PlainBill[] } | null = null
  const comesOut = () => {
    const [bill, ...others] = later
    if (bill === undefined) return
    out = { due: bill.due, parts: [...(out && !isPaid ? out.parts : []), bill] }
    later = others
  }
  if (isOut) comesOut()

  let [planned, ofOthers] = [0, 0]
  for (let passed = 0; passed < days; passed++) {
    const day = addDays(today, passed)
    const before = out as { due: DateKey } | null
    if (before !== null && day > before.due && !waits) isPaid = true
    if (later[0] !== undefined && day > later[0].statement) {
      comesOut()
      ;[waits, isPaid] = [false, false]
    }
    const known = out as { due: DateKey; parts: PlainBill[] } | null
    const payments = moves.filter(({ toAccountId, on }) => toAccountId === id && on === day)
    // On the same day, those that lower the figure come first.
    for (const isHere of [true, false]) {
      for (const { accountId, amount } of payments) {
        if (counts(accountId) !== isHere) continue
        if (isHere) planned += amount
        let rest = amount
        for (const bill of [...(known !== null && !isPaid ? known.parts : []), ...later]) {
          if (!isHere && counts(bill.payer)) continue
          const taken = Math.min(rest, bill.left)
          bill.left -= taken
          rest -= taken
          if (isHere && !counts(bill.payer)) ofOthers += taken
        }
        if (!isPaid) waits = true
      }
    }
  }
  return Math.max(planned, need + ofOthers)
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
