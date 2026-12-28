import type { DateKey } from "@/shared/date"
import { type Paise, rupees } from "@/shared/money"
import { isCounted, withoutSpending } from "@/modules/money/domain"
import { cardsIn, countedIn, type PlannedMove, plannedUntil } from "./movements"
import { type CardSetAside, setAsideForCards } from "./set-aside"
import type { Shortfall } from "./shortfall"
import type { MoneySnapshot } from "./snapshot"
import { type Window, windowOf } from "./window"

/** One line of "How?". What makes the figure smaller is below zero. */
export type SumLine =
  | { of: "account"; accountId: string; amount: Paise }
  /** What arrives, and what leaves for bills and transfers, up to the lowest day. */
  | { of: "income" | "bills"; amount: Paise }
  | ({ of: "card" } & CardSetAside)
  | { of: "cushion"; amount: Paise }
  /** What is missing. It comes last and brings the sum up to ₹0. */
  | { of: "short-by"; amount: Paise }

export interface SafeToSpend {
  /** What to show: never below zero. */
  amount: Paise
  raw: Paise
  window: Window
  /** The lowest balance in the window, with everything about cards left out. */
  lowest: { date: DateKey; amount: Paise }
  setAside: readonly CardSetAside[]
  cushion: Paise
  perDay: Paise
  /** What today may cost: safe to spend as it was this morning, divided by the days. */
  share: Paise
  /** The share less today's everyday spending. Below zero when more was spent. */
  leftToday: Paise
  /** They always add up to `amount`. */
  lines: readonly SumLine[]
  short: Shortfall | null
}

/** A share for each day, rounded down to whole rupees. */
const aDay = (amount: Paise, { days }: Window): Paise => {
  const rupee = rupees(1)
  return Math.max(0, Math.floor(amount / (days * rupee)) * rupee)
}

/** What the accounts that count gain and lose together, in order. */
interface Change {
  on: DateKey
  change: Paise
}

/** The changes that are known to come, without what is planned for a card. */
function changesOf(snapshot: MoneySnapshot, planned: readonly PlannedMove[]): readonly Change[] {
  const counts = countedIn(snapshot)
  const cards = new Set(cardsIn(snapshot).map(({ account }) => account.id))
  return planned.flatMap(({ on, item, awaited, effects }) => {
    if (awaited || (item.toAccountId !== null && cards.has(item.toAccountId))) return []
    const counted = effects.filter(({ accountId }) => counts(accountId))
    const change = counted.reduce((sum, { amount }) => sum + amount, 0)
    return change === 0 ? [] : [{ on, change }]
  })
}

/** The lowest balance at the end of a day, and the first day that has it. */
function lowestOf(held: Paise, today: DateKey, changes: readonly Change[]): SafeToSpend["lowest"] {
  let balance = held
  // What is known to come today can only leave, so today never ends higher than it is now.
  let lowest = { date: today, amount: held }
  changes.forEach(({ on, change }, index) => {
    balance += change
    if (changes[index + 1]?.on !== on && balance < lowest.amount) {
      lowest = { date: on, amount: balance }
    }
  })
  return lowest
}

const total = (parts: readonly { amount: Paise }[]) =>
  parts.reduce((sum, { amount }) => sum + amount, 0)

/** How much higher the figure was before today's spending. What a card had in credit did not lower it. */
function loweredToday(
  snapshot: MoneySnapshot,
  planned: readonly PlannedMove[],
  window: Window,
  setAside: readonly CardSetAside[],
): Paise {
  const { accounts, today } = snapshot
  const spentBy = (accountId: string) => snapshot.everydayToday[accountId] ?? 0
  const spent = accounts.reduce(
    (sum, { account }) => (isCounted(account) ? sum + spentBy(account.id) : sum),
    0,
  )
  if (snapshot.cards.every(({ accountId }) => spentBy(accountId) === 0)) return spent
  const cards = snapshot.cards.map((facts) =>
    withoutSpending(facts, spentBy(facts.accountId), today),
  )
  return spent + total(setAside) - total(setAsideForCards({ ...snapshot, cards }, planned, window))
}

/** The figure that Home shows, with everything that explains it. */
export function safeToSpend(snapshot: MoneySnapshot): SafeToSpend {
  const { today, accounts, settings, everydayToday } = snapshot
  const { cushion } = settings
  const window = windowOf(snapshot)
  const planned = plannedUntil(snapshot, window.to)
  const spendable = accounts.filter(({ account }) => isCounted(account))
  const held = spendable.reduce((sum, { balance }) => sum + balance, 0)

  const changes = changesOf(snapshot, planned)
  const lowest = lowestOf(held, today, changes)
  const setAside = setAsideForCards(snapshot, planned, window)
  const raw = setAside.reduce((rest, { amount }) => rest - amount, lowest.amount - cushion)
  const share = aDay(raw + loweredToday(snapshot, planned, window, setAside), window)

  const upToLowest = changes.filter(({ on }) => on <= lowest.date).map(({ change }) => change)
  const income = upToLowest.reduce((sum, change) => sum + Math.max(0, change), 0)
  const bills = upToLowest.reduce((sum, change) => sum + Math.min(0, change), 0)
  const lines: SumLine[] = [
    ...spendable
      // Nothing is left to say of one that is closed, unless a change puts something in it again.
      .filter(({ closed, balance }) => !closed || balance !== 0)
      .map(({ account, balance }): SumLine => {
        return { of: "account", accountId: account.id, amount: balance }
      }),
    ...(income > 0 ? [{ of: "income", amount: income } as const] : []),
    ...(bills < 0 ? [{ of: "bills", amount: bills } as const] : []),
    ...setAside.map((card): SumLine => ({ of: "card", ...card, amount: 0 - card.amount })),
    { of: "cushion", amount: 0 - cushion },
  ]
  if (raw < 0) lines.push({ of: "short-by", amount: -raw })

  const amount = Math.max(0, raw)
  return {
    amount,
    raw,
    window,
    lowest,
    setAside,
    cushion,
    perDay: aDay(amount, window),
    share,
    leftToday: Object.values(everydayToday).reduce((left, amount) => left - amount, share),
    lines,
    short:
      raw < 0
        ? {
            amount: -raw,
            date: lowest.date,
            because: lowest.amount < cushion ? "balance" : "cards",
            cards: setAside.filter(({ amount }) => amount > 0).length,
          }
        : null,
  }
}
