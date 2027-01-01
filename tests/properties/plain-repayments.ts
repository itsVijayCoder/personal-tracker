import type { DateKey } from "../../src/shared/date"

/*
 * Planned repayments, told slowly. It keeps books of its own from what somebody did, and hands out
 * every payment coin by coin. Nothing here knows of the columns or the rules of the app.
 */

/** All amounts of the histories are made of these. */
const coin = 100_00

/** Something that was said once: so much, by this day. A new amount is said anew. */
interface Promised {
  itemId: string
  person: string
  /** 1 when you pay them, -1 when they pay you. */
  way: 1 | -1
  day: DateKey
  amount: number
  /** The places in the story between which it held. */
  from: number
  until: number
}

/** Money that moved between you, by whatever form. */
interface Moved {
  entryId: string
  /** What it does to what is open with each of them. */
  changes: ReadonlyMap<string, number>
  /** Where in the story it began to move somebody this way. */
  at: number
}

type Page = Promised | Moved
interface Turn {
  book: "promised" | "moved"
  id: string
  before: Page | undefined
  after: Page | undefined
}

/** By the day, and on one day what was said first. */
const earlierFirst = (one: Promised, other: Promised) =>
  one.day < other.day ? -1 : one.day > other.day ? 1 : one.from - other.from

export class PlainBooks {
  private readonly promised = new Map<string, Promised>()
  private readonly moved = new Map<string, Moved>()
  private place = 0
  private turns: Turn[] = []

  /** Something else happens now. What was written since is one change. */
  next(): readonly Turn[] {
    const turns = this.turns
    this.turns = []
    this.place += 1
    return turns
  }

  private write(book: Turn["book"], id: string, after: Page | undefined): void {
    const pages = this[book] as Map<string, Page>
    this.turns.push({ book, id, before: pages.get(id), after })
    if (after === undefined) pages.delete(id)
    else pages.set(id, after)
  }

  /** Every page is as it was before a change. */
  takeBack(turns: readonly Turn[]): void {
    for (const { book, id, before } of turns.toReversed()) this.write(book, id, before)
  }

  private holding(itemId: string): [string, Promised] | undefined {
    return [...this.promised].find(
      ([, one]) => one.itemId === itemId && one.until === Number.POSITIVE_INFINITY,
    )
  }

  promise(one: Omit<Promised, "from" | "until">): void {
    const known = this.holding(one.itemId)
    if (known) this.write("promised", known[0], { ...known[1], until: this.place })
    const page = { ...one, from: this.place, until: Number.POSITIVE_INFINITY }
    this.write("promised", `${one.itemId} ${String(this.place)}`, page)
  }

  /**
   * The same promise for another day. Where that would hand old payments to others, only the rest goes
   * to that day, and what was paid stays where it was, as `part`.
   */
  toDay(itemId: string, day: DateKey, part: string | undefined): void {
    const known = this.holding(itemId)
    if (known === undefined) return
    const others = () =>
      JSON.stringify([...this.handOut()].filter(([id]) => id !== known[0]).sort())
    const [paid, before] = [this.handOut().get(known[0]) ?? 0, others()]
    this.promised.set(known[0], { ...known[1], day })
    const isSame = others() === before
    this.promised.set(known[0], known[1])
    if (isSame) {
      this.write("promised", known[0], { ...known[1], day })
      return
    }
    if (part !== undefined)
      this.write("promised", known[0], { ...known[1], itemId: part, amount: paid })
    this.promise({ ...known[1], itemId, day, amount: known[1].amount - paid })
  }

  end(itemId: string): void {
    const known = this.holding(itemId)
    if (known) this.write("promised", known[0], { ...known[1], until: this.place })
  }

  /** An entry as it is now. One that still moves one of them the way it did is the same payment. */
  payment(entryId: string, changes: ReadonlyMap<string, number>): void {
    const known = this.moved.get(entryId)
    const isStill =
      known !== undefined &&
      [...changes].some(([who, by]) => Math.sign(known.changes.get(who) ?? 0) === Math.sign(by))
    if (changes.size === 0) {
      if (known) this.write("moved", entryId, undefined)
      return
    }
    this.write("moved", entryId, { entryId, changes, at: isStill ? known.at : this.place })
  }

  /** What was paid of each promise. */
  private handOut(): ReadonlyMap<string, number> {
    const paid = new Map<string, number>()
    const byDay = [...this.promised].sort(([, one], [, other]) => earlierFirst(one, other))
    for (const { changes, at } of [...this.moved.values()].sort((a, b) => a.at - b.at)) {
      for (const [person, by] of changes) {
        for (let coins = Math.abs(by) / coin; coins > 0; coins--) {
          const taker = byDay.find(
            ([id, one]) =>
              one.person === person &&
              one.way === Math.sign(by) &&
              one.from < at &&
              at <= one.until &&
              (paid.get(id) ?? 0) < one.amount,
          )
          if (taker) paid.set(taker[0], (paid.get(taker[0]) ?? 0) + coin)
        }
      }
    }
    return paid
  }

  /** What is still to come of each plan by its item, and never more than is open. */
  left(balances: ReadonlyMap<string, number>): ReadonlyMap<string, number> {
    const paid = this.handOut()
    const plans = [...this.promised]
      .filter(([, one]) => one.until === Number.POSITIVE_INFINITY)
      .map(([id, one]) => ({ ...one, rest: one.amount - (paid.get(id) ?? 0) }))
    for (const [person, balance] of balances) {
      for (const way of [1, -1] as const) {
        const own = plans
          .filter((one) => one.person === person && one.way === way)
          .sort((one, other) => earlierFirst(other, one))
        const open = Math.max(0, -balance * way)
        while (own.reduce((sum, { rest }) => sum + rest, 0) > open) {
          const last = own.find(({ rest }) => rest > 0)
          if (last) last.rest -= coin
        }
      }
    }
    return new Map(plans.filter(({ rest }) => rest > 0).map(({ itemId, rest }) => [itemId, rest]))
  }

  dayOf(itemId: string): DateKey | undefined {
    return this.holding(itemId)?.[1].day
  }

  has(itemId: string): boolean {
    return this.holding(itemId) !== undefined
  }
}
