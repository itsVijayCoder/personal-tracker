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
  due: DateKey
  payer: string
  left: number
  /** Such a bill is open until the one after it is due, unless somebody says that it is paid. */
  waits: boolean
  nextDue: DateKey
}

/** Pays the bills in order, and says what is over. */
const pay = (bills: PlainBill[], amount: number) =>
  bills.reduce((rest, bill) => {
    const taken = Math.min(bill.left, rest)
    bill.left -= taken
    if (taken > 0) bill.waits = true
    return rest - taken
  }, amount)

/** What is on each bill of a card with all that is planned on it: the one that is out comes first. */
function billsIn(
  { today, accounts, cards }: MoneySnapshot,
  id: string,
  moves: readonly { accountId: string; on: DateKey; amount: number }[],
): PlainBill[] {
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
  const known = out && { due: out.dueDate, payer: out.paidFromId, left: onBill, waits }
  const bills = known ? [{ ...known, nextDue: nextOn(dueDay, out.endsOn) }] : []
  const charges = moves.filter(({ accountId }) => accountId === id)
  let growing = -balance - onBill
  let from: DateKey = "2000-01-01"
  let statement = out?.endsOn ?? nextOn(statementDay, addDays(today, -1))
  for (let month = 0; month < 4; month++) {
    const onIt = charges.filter(({ on }) => on > from && on <= statement)
    growing = onIt.reduce((sum, { amount }) => sum + amount, growing)
    bills.push({
      due: nextOn(dueDay, statement),
      payer: paidFromId,
      left: Math.max(0, growing),
      waits: false,
      nextDue: nextOn(dueDay, addMonths(statement, 1)),
    })
    // What a card has in credit waits for the next one.
    growing = Math.min(0, growing)
    from = statement
    statement = addMonths(statement, 1)
  }
  return bills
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
  const setAside = cards.map((id) => {
    const bills = billsIn(snapshot, id, moves).filter(
      ({ payer, due }) => !counts(payer) || settings.cardsPaidFrom === "now" || due <= to,
    )
    const payments = moves
      .filter(({ toAccountId }) => toAccountId === id)
      // On the same day, those that lower the figure come first.
      .sort((a, b) => Number(counts(b.accountId)) - Number(counts(a.accountId)))
      .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
    let leaves = 0
    for (const { on, amount, accountId } of payments) {
      const open = bills.filter(({ due, waits, nextDue }) => (waits ? nextDue : due) >= on)
      if (counts(accountId)) {
        leaves += amount
        const over = pay(open, amount)
        pay(
          bills.filter(({ payer }) => counts(payer)),
          over,
        )
      } else
        pay(
          open.filter(({ payer }) => !counts(payer)),
          amount,
        )
    }
    return bills.reduce((sum, { payer, left }) => (counts(payer) ? sum + left : sum), leaves)
  })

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
