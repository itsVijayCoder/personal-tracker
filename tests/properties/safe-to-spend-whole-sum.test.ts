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
import { aWorld, counted } from "./money-world"

const counts = (id: string | null) => counted.some((one) => one === id)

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
    const { account } = accounts.find(({ account }) => account.id === id) ?? {}
    const payer = account?.holder === "me" ? account.card?.paidFromId : undefined
    const owed = Math.max(
      0,
      total(moves.filter(({ accountId }) => accountId === id)) - balanceOf(id),
    )
    // A bill that is out leaves its own payer, and all the rest the one that pays the card now.
    const facts = snapshot.cards.find(({ accountId }) => accountId === id)
    const out = facts?.bills.at(-1)
    const billed = facts?.looks.findLast(({ date }) => out && date <= out.statementDate)?.owed ?? 0
    const paid =
      facts?.days.reduce(
        (sum, one) => (out && one.date > out.statementDate ? sum + one.paid : sum),
        0,
      ) ?? 0
    const onBill = Math.max(0, Math.min(billed - paid, -balanceOf(id)))
    const here =
      (counts(out?.paidFromId ?? null) ? onBill : 0) + (counts(payer ?? null) ? owed - onBill : 0)
    const isToCard = moves.filter(
      ({ toAccountId, accountId }) => toAccountId === id && counts(accountId),
    )
    return Math.max(here, total(isToCard))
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

describe("raw", () => {
  it(
    "is the lowest evening less the cards and the cushion, as a plain sum finds it",
    time,
    async () => {
      await fc.assert(
        fc.property(aWorld("now"), anyPayer, ({ world: { snapshot: drawn } }, payer) => {
          const accounts = drawn.accounts.map(({ account, ...state }) =>
            payer !== null && account.id === card.id && account.holder === "me" && account.card
              ? { ...state, account: { ...account, card: { ...account.card, paidFromId: payer } } }
              : { ...state, account },
          )
          const snapshot = { ...drawn, accounts }
          expect(safeToSpend(snapshot).raw).toBe(plainSum(snapshot))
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
