import { expect, it } from "vitest"
import type { CardAccount, Entry } from "@/modules/money/domain"
import { bank, card, check, entry } from "../../../../tests/fixtures/money"
import { snapshot, snapshotOf } from "../../../../tests/fixtures/timeline"
import { deletedText } from "./let-go"

/*
 * Christmas Day 2026. ₹1,801 were bought with the everyday card on 10 November. Its bill of the 20th
 * was due on 8 December, and the next one is out. That of the slow card was made on the 26th and due
 * on 14 December. The next one comes tomorrow.
 */

const slow: CardAccount = {
  ...card,
  id: "slow",
  name: "Slow card",
  card: { statementDay: 26, dueDay: 14, paidFromId: "bank" },
}
const day = (date: string) => `the ${date.slice(8)}.${date.slice(5, 7)}`
const paid = (change: Partial<Entry>): Entry =>
  entry({ id: "paid", kind: "move", toAccountId: "card", amount: 1_801_00, ...change })

/** What is said when the payment of a card is deleted: the recorded one, or else the assumed one. */
function says(on: CardAccount, recorded?: Entry): string {
  const bought = entry({ id: "shoes", accountId: on.id, amount: 1_801_00, date: "2026-11-10" })
  const world = snapshotOf({
    accounts: [bank, on],
    checks: ["bank", on.id].map((accountId) => check({ accountId, amount: 0, date: "2026-11-01" })),
    entries: recorded === undefined ? [bought] : [bought, recorded],
    statements: [],
    items: [],
    settings: snapshot().settings,
  })
  const payment = recorded ?? world.assumed[0]
  if (payment === undefined) throw new Error("nothing was paid")
  return deletedText(world, payment, { day })
}

it("says that a bill waits when its assumed payment is deleted", () => {
  expect(says(slow)).toBe("Entry deleted. The bill due the 14.12 waits until you pay it")
})

it("says where it is when the next bill is out already", () => {
  expect(says(card)).toBe("Entry deleted. What it paid is on the bill due the 08.01 now")
})

it("says that the app takes a bill as paid again when a recorded payment is deleted", () => {
  const recorded = paid({ toAccountId: "slow", date: "2026-12-10" })
  expect(says(slow, recorded)).toBe("Entry deleted. The bill due the 14.12 is taken as paid again")
})

it("says nothing more of a bill that is not due yet, or of another entry", () => {
  const early = { ...slow, card: { ...slow.card, statementDay: 5, dueDay: 25 } }
  expect(says(early, paid({ toAccountId: "slow", date: "2026-12-10" }))).toBe("Entry deleted")
  expect(says(card, entry())).toBe("Entry deleted")
})
