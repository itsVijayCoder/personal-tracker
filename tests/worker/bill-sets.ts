import * as fc from "fast-check"
import {
  type CardBill,
  cardBills,
  knownBills,
  type StoredAccount,
  type StoredCheck,
  type StoredEntry,
  type StoredStatement,
} from "../../src/modules/money/domain"
import { addDays, addMonths } from "../../src/shared/date"
import { accountRow, billRow, cardRow, checkRow, entryRow } from "../fixtures/lists"

/* Random cards with bills, checks and entries over half a year, each set with a card of its own. */

export const today = "2026-12-25"

const paise = fc.integer({ min: 1, max: 90_000_00 })
const back = fc.oneof(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 170 }))

const oneSet = fc.record({
  statementDay: fc.integer({ min: 1, max: 28 }),
  dueDay: fc.integer({ min: 1, max: 28 }),
  /** The latest first. One that is left out was never stored. */
  bills: fc.array(
    fc.option(fc.record({ amount: paise, confirmed: fc.boolean(), reopened: fc.boolean() }), {
      freq: 4,
      nil: null,
    }),
    { maxLength: 5, size: "max" },
  ),
  checks: fc.array(
    fc.record({ amount: paise, back, onBill: fc.option(fc.nat(4), { nil: null }) }),
    { maxLength: 4 },
  ),
  entries: fc.array(
    fc.record({
      kind: fc.constantFrom("out", "out", "back", "pays", "from the card"),
      amount: paise,
      back,
      enteredAt: fc.nat(6),
      beforeCheck: fc.boolean(),
      nextBill: fc.boolean(),
    }),
    { maxLength: 24, size: "max" },
  ),
})
type Draw = typeof oneSet extends fc.Arbitrary<infer T> ? T : never

export interface BillSet {
  accounts: StoredAccount[]
  statements: StoredStatement[]
  checks: StoredCheck[]
  entries: StoredEntry[]
  /** As the rules work them out from everything there is. */
  expected: readonly CardBill[]
}

function setOf(draw: Draw, index: number): BillSet {
  const idOf = (order: number) =>
    `00000000-0000-4000-8000-${String(index * 100 + order).padStart(12, "0")}`
  const [bankId, cardId] = [idOf(0), idOf(1)]
  const { statementDay, dueDay } = draw
  const thisMonth = addMonths(today, 0, statementDay)
  const last = thisMonth < today ? thisMonth : addMonths(today, -1, statementDay)

  const accounts = [
    accountRow(`bank ${String(index)}`, { id: bankId }),
    cardRow(`card ${String(index)}`, { id: cardId, statementDay, dueDay, paidFromId: bankId }),
  ]
  const statements = draw.bills.flatMap((bill, order) => {
    if (bill === null) return []
    const statementDate = addMonths(last, -order)
    const due = addMonths(statementDate, 0, dueDay)
    const dueDate = due > statementDate ? due : addMonths(statementDate, 1, dueDay)
    return [
      billRow("card", { ...bill, id: idOf(order), accountId: cardId, statementDate, dueDate }),
    ]
  })
  const first = { amount: 0, back: 180, onBill: null }
  const checks = [
    checkRow("bank", 0, { id: idOf(50), accountId: bankId }),
    ...[first, ...draw.checks].map(({ amount, back: days, onBill }, order) =>
      checkRow("card", -amount, {
        id: idOf(order),
        accountId: cardId,
        date: onBill === null ? addDays(today, -days) : addMonths(last, -onBill),
        ofStatement: onBill !== null,
        checkedAt: order,
      }),
    ),
  ]
  const entries = draw.entries.map(({ kind, back: days, beforeCheck, ...rest }, order) => {
    const isMove = kind === "pays" || kind === "from the card"
    const [from, to] = kind === "pays" ? [bankId, cardId] : [cardId, bankId]
    return entryRow("Any", {
      ...rest,
      id: idOf(order),
      kind: isMove ? "move" : kind,
      accountId: from,
      toAccountId: isMove ? to : null,
      date: addDays(today, 1 - days),
      beforeCheck,
      toBeforeCheck: beforeCheck,
    })
  })
  const record = {
    account: {
      ...({ id: cardId, name: "card", holder: "me", behaviour: "card", cash: false } as const),
      ...{ counts: true, loan: null, card: { statementDay, dueDay, paidFromId: bankId } },
    },
    statements: knownBills(statements),
    checks: checks.filter(({ accountId }) => accountId === cardId),
    entries: entries.map((row) => ({ ...row, goalId: null })),
  }
  return { accounts, statements, checks, entries, expected: cardBills(record, today) }
}

export const billSets = async (count: number, seed: number): Promise<BillSet[]> =>
  (await fc.sample(oneSet, { numRuns: count, seed })).map(setOf)
