import type { Entry } from "@/modules/money/domain"
import { type MoneySnapshot, windowOf, withEntry } from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { at, bank, entry, ravi, secondBank } from "../fixtures/money"
import { cardsOf, today } from "../fixtures/timeline"
import {
  counted,
  type Draw,
  type Mode,
  nextOn,
  openUntilOf,
  plannedTo,
  withItems,
  type World,
} from "./money-world"

/** What `raw` must do after a change, or null when the row says nothing about this world. */
type Outcome = { after: MoneySnapshot; by: Paise } | null

/** One row of the table in docs/plan/m05-money-rules.md, task 8. */
export interface Row {
  name: string
  modes: readonly Mode[]
  /** Cases that must not be rare, or the row proves little. */
  reaches: readonly Seen[]
  change: (world: World, draw: Draw) => Outcome
}

/** What a case can be, for counting. */
export type Seen =
  | "nothing planned"
  | "planned below the need"
  | "planned as much as the need"
  | "planned above the need"
  | "card paid from an account that counts"
  | "card paid from another account"
  | "card in credit"
  | "until payday"
  | "salary late"
  | "no payday"
  | "short"
  | "lowest later than today"

const both = ["now", "next"] as const
const windows = [
  "until payday",
  "salary late",
  "no payday",
  "short",
  "lowest later than today",
] as const
const anyPlan = [
  "nothing planned",
  "planned below the need",
  "planned as much as the need",
  "planned above the need",
] as const
const anyPayer = [
  "card paid from an account that counts",
  "card paid from another account",
] as const
const everything = [...windows, ...anyPlan, ...anyPayer, "card in credit"] as const

const paysHere = ({ subject }: World) => counted.some((id) => id === subject.card.paidFromId)

/** From one paisa up to the limit itself. Null when there is no room. */
function upTo(limit: Paise, { size, part }: Draw): Paise | null {
  if (limit < 1) return null
  if (size === "most") return limit
  return size === "least" ? 1 : Math.max(1, Math.floor((limit * part) / 100))
}

/** An entry of today, typed after every check. */
const now = ({ snapshot }: World, change: Partial<Entry>) =>
  withEntry(snapshot, {
    after: entry({ id: "new", date: today, enteredAt: at(25, 12), ...change }),
  })
const pays = (world: World, from: string, amount: Paise) =>
  now(world, { kind: "move", accountId: from, toAccountId: world.subject.id, amount })

const dayOfPlan = ({ snapshot }: World, { day }: Draw) =>
  addDays(today, day % windowOf(snapshot).days)
function plans(world: World, draw: Draw, from: string, amount: Paise) {
  const date = dayOfPlan(world, draw)
  return withItems(world.snapshot, plannedTo(world.subject.id, from, amount, date, "new plan"))
}

/** Whether no payment to the card is planned for after a day. Those come on top of what is needed. */
const hasNoneAfter = ({ snapshot, subject }: World, day: DateKey) => {
  const { to } = windowOf(snapshot)
  return snapshot.items.every(({ item: { toAccountId, startsOn } }) => {
    return toAccountId !== subject.id || startsOn <= day || startsOn > to
  })
}

export const transfers: readonly Row[] = [
  {
    name: "stays after a transfer between two accounts that count",
    modes: both,
    reaches: everything,
    change: (world, { payer, amount }) => {
      const accountId = payer
      const toAccountId = payer === bank.id ? secondBank.id : bank.id
      return { after: now(world, { kind: "move", accountId, toAccountId, amount }), by: 0 }
    },
  },
  {
    name: "stays with the same money split over two banks",
    modes: both,
    reaches: everything,
    change: ({ snapshot }, { amount, bits }) => {
      const third = { ...bank, id: "third" }
      const accounts = snapshot.accounts.flatMap((state) => {
        if (state.account.id !== bank.id) return [state]
        const check = { ...state.check, accountId: third.id }
        return [
          { ...state, balance: state.balance - amount },
          { ...state, account: third, check, balance: amount },
        ]
      })
      // Some of what the bank paid or received moves with it.
      const items = snapshot.items.map((state, index) => {
        const moves = state.item.accountId === bank.id && ((bits >> (index % 8)) & 1) === 1
        return moves ? { ...state, item: { ...state.item, accountId: third.id } } : state
      })
      return { after: { ...snapshot, accounts, items }, by: 0 }
    },
  },
]

export const withoutEffect: readonly Row[] = [
  {
    name: "stays after a write-off",
    modes: both,
    reaches: everything,
    change: (world, { amount }) => ({ after: now(world, { accountId: ravi.id, amount }), by: 0 }),
  },
  {
    name: "stays when the month starts on another day",
    modes: both,
    reaches: everything,
    change: ({ snapshot }, { day }) => {
      const settings = { ...snapshot.settings, monthStart: (day % 28) + 1 }
      return { after: { ...snapshot, settings }, by: 0 }
    },
  },
  {
    name: "stays after planning a card payment from an account that does not count",
    modes: both,
    reaches: everything,
    change: (world, draw) => ({ after: plans(world, draw, draw.other, draw.amount), by: 0 }),
  },
  {
    name: "stays when the due day moves",
    modes: ["now"],
    reaches: everything,
    change: (world, { day }) => {
      const { snapshot, subject, openUntil } = world
      const dueDay = (day % 28) + 1
      const account = { ...subject, card: { ...subject.card, dueDay } }
      const accounts = snapshot.accounts.map((state) =>
        state.account.id === subject.id ? { ...state, account } : state,
      )
      const cards = snapshot.cards.map((facts) => {
        const bills = facts.bills.map((bill) => {
          const dueDate = nextOn(dueDay, bill.statementDate)
          // One that is past its day is open only because somebody said that it has not gone out yet.
          return { ...bill, dueDate, reopened: bill.reopened || dueDate < today }
        })
        return facts.accountId === subject.id ? { ...facts, bills } : facts
      })
      const both = [openUntil, openUntilOf({ cards }, account)]
      if (!both.every((day) => hasNoneAfter(world, day))) return null
      return { after: { ...snapshot, accounts, cards }, by: 0 }
    },
  },
]

export const paying: readonly Row[] = [
  {
    name: "stays when an account that counts pays any part of a counted card, or of its bill due before payday",
    modes: both,
    reaches: [...windows, "nothing planned", "planned below the need"],
    change: (world, draw) => {
      if (!paysHere(world)) return null
      const amount = upTo(Math.min(world.owed, world.need - world.planned), draw)
      return amount === null || !world.isInTime
        ? null
        : { after: pays(world, draw.payer, amount), by: 0 }
    },
  },
  {
    name: "stays with the same debt over two cards with one payer",
    modes: ["now"],
    reaches: [...windows, ...anyPayer, "nothing planned", "planned below the need"],
    change: (world, { part, bits }) => {
      const { snapshot, subject, owed, need, planned } = world
      const debt = snapshot.accounts.find(({ account }) => account.id === subject.id)
      if (debt === undefined || debt.balance > 0 || planned > need) return null
      if (!hasNoneAfter(world, world.openUntil)) return null
      const { to } = windowOf(snapshot)
      const twin = { ...subject, id: "twin" }
      const onTwin = Math.floor((owed * part) / 100)
      const ofTwin = (index: number) => ((bits >> (index % 8)) & 1) === 1
      const accounts = [
        ...snapshot.accounts.map((state) =>
          state === debt ? { ...state, balance: onTwin - owed } : state,
        ),
        { ...debt, account: twin, balance: 0 - onTwin },
      ]
      // What is due on each card, and what is planned for it, is shared out as well.
      const items = snapshot.items.map((state, index) => {
        if (!ofTwin(index)) return state
        const { accountId, toAccountId } = state.item
        if (accountId === subject.id)
          return { ...state, item: { ...state.item, accountId: twin.id } }
        if (toAccountId === subject.id) {
          return { ...state, item: { ...state.item, toAccountId: twin.id } }
        }
        return state
      })
      const pays = counted.some((id) => id === subject.card.paidFromId)
      const isEnough = ([id, debt]: [string, number]) => {
        const due = items.map(({ item }) => item).filter(({ startsOn }) => startsOn <= to)
        const sum = (some: typeof due) => some.reduce((all, { amount }) => all + amount, 0)
        const needs = pays ? debt + sum(due.filter(({ accountId }) => accountId === id)) : 0
        const planned = due.filter(
          ({ accountId, toAccountId }) =>
            toAccountId === id && counted.some((payer) => payer === accountId),
        )
        return sum(planned) <= needs
      }
      if (
        ![
          [subject.id, owed - onTwin] as [string, number],
          [twin.id, onTwin] as [string, number],
        ].every(isEnough)
      )
        return null
      return { after: { ...snapshot, accounts, items, cards: cardsOf(accounts) }, by: 0 }
    },
  },
  {
    name: "stays when an account that does not count pays a card that is not counted",
    modes: both,
    reaches: [...windows, "nothing planned", "planned above the need"],
    change: (world, draw) => {
      const amount = paysHere(world) ? null : upTo(world.owed, draw)
      return amount === null ? null : { after: pays(world, draw.other, amount), by: 0 }
    },
  },
  {
    name: "rises by the amount when an account that does not count pays part of a counted card",
    modes: ["now"],
    reaches: [...windows, "nothing planned", "planned below the need"],
    change: (world, draw) => {
      if (!paysHere(world)) return null
      const amount = upTo(Math.min(world.owed, world.need - world.planned), draw)
      return amount === null || !world.isInTime
        ? null
        : { after: pays(world, draw.other, amount), by: amount }
    },
  },
]

export const planning: readonly Row[] = [
  {
    name: "stays after planning a payment that fits into the need with everything planned already",
    modes: both,
    reaches: [...windows, "nothing planned", "planned below the need"],
    change: (world, draw) => {
      const amount = upTo(world.need - world.planned, draw)
      if (amount === null || dayOfPlan(world, draw) > world.openUntil || !world.isInTime)
        return null
      return { after: plans(world, draw, draw.payer, amount), by: 0 }
    },
  },
  {
    name: "falls by the amount after planning a payment when the need is planned already",
    modes: both,
    reaches: [
      ...windows,
      ...anyPayer,
      "planned as much as the need",
      "planned above the need",
      "card in credit",
    ],
    change: (world, draw) =>
      world.planned < world.need || !world.isInTime
        ? null
        : { after: plans(world, draw, draw.payer, draw.amount), by: -draw.amount },
  },
]

export const spending: readonly Row[] = [
  {
    name: "falls by the amount after spending from an account that counts",
    modes: both,
    reaches: everything,
    change: (world, { payer: accountId, amount }) => {
      return { after: now(world, { accountId, amount }), by: -amount }
    },
  },
  {
    name: "falls by the amount after lending",
    modes: both,
    reaches: everything,
    change: (world, { payer: accountId, amount }) => {
      const lent = now(world, { kind: "move", accountId, toAccountId: ravi.id, amount })
      return { after: lent, by: -amount }
    },
  },
  {
    name: "falls by the amount when an account that counts pays a card that is not counted",
    modes: both,
    reaches: [...windows, "nothing planned", "planned above the need"],
    change: (world, draw) => {
      const amount = paysHere(world) ? null : upTo(world.owed, draw)
      return amount === null ? null : { after: pays(world, draw.payer, amount), by: -amount }
    },
  },
  {
    name: "falls by the amount after buying by a counted card with nothing in credit",
    modes: ["now"],
    reaches: [
      ...windows,
      "nothing planned",
      "planned below the need",
      "planned as much as the need",
    ],
    change: (world, { amount }) => {
      const { snapshot, subject, need, planned } = world
      const state = snapshot.accounts.find(({ account }) => account.id === subject.id)
      if (
        !paysHere(world) ||
        state === undefined ||
        state.balance > 0 ||
        planned > need ||
        !world.isInTime
      )
        return null
      return { after: now(world, { accountId: subject.id, amount }), by: -amount }
    },
  },
]

export const planEnough: readonly Row[] = [
  {
    name: "falls by the amount when an account that counts pays a bill early, with none due before payday",
    modes: ["next"],
    reaches: [
      ...windows.filter((name) => name !== "no payday"),
      "nothing planned",
      "planned above the need",
    ],
    change: (world, draw) => {
      if (!paysHere(world) || world.need > 0) return null
      const amount = upTo(world.owed, draw)
      return amount === null ? null : { after: pays(world, draw.payer, amount), by: -amount }
    },
  },
  {
    name: "falls by the amount when an account that counts pays any card whose need is planned",
    modes: both,
    reaches: [...windows, ...anyPayer, "planned as much as the need", "planned above the need"],
    change: (world, draw) => {
      const amount = world.planned < world.need || !world.isInTime ? null : upTo(world.owed, draw)
      return amount === null ? null : { after: pays(world, draw.payer, amount), by: -amount }
    },
  },
  {
    name: "stays when an account that does not count pays any card whose need is planned",
    modes: both,
    reaches: [...windows, ...anyPayer, "planned as much as the need", "planned above the need"],
    change: (world, draw) => {
      const amount = world.planned < world.need || !world.isInTime ? null : upTo(world.owed, draw)
      return amount === null ? null : { after: pays(world, draw.other, amount), by: 0 }
    },
  },
]
