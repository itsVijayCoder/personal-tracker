import {
  type AccountInput,
  billOfDay,
  cardBills,
  type Entry,
  entryFrom,
  type EntryInput,
  openBill,
} from "../../src/modules/money/domain"
import { isGuess } from "../../src/modules/money/domain/card-facts"
import { withPaid } from "../../src/modules/entry/domain/offers"
import { knownFrom, type MoneySnapshot } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import type { Step, Story } from "./stories"

/* The stories of a card, told to the app itself: each step is what a screen would send. */

const [bank, other, card] = [idOf("Main bank"), idOf("Second bank"), idOf("Everyday card")]
const food = categoryOf("Food").id
/** Nothing here says what an account holds before anything else has happened on that day. */
const early = (day: DateKey) => Date.parse(`${day}T01:00:00Z`)

export function startOf({ start, terms, checks = [] }: Omit<Story, "name" | "ends">): Start {
  const looks = [start?.card ?? { date: "2026-11-01", owed: 0 }, ...checks]
  const bankDay = start?.bank ?? "2026-12-20"
  return {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Second bank", { position: 1 }),
      cardRow("Everyday card", { position: 2, ...terms }),
    ],
    balanceChecks: [
      checkRow("Main bank", 20_000_00, { date: bankDay, checkedAt: early(bankDay) }),
      checkRow("Second bank", 20_000_00, { date: bankDay, checkedAt: early(bankDay) }),
      ...looks.map(({ date, owed }) =>
        checkRow("Everyday card", 0 - owed * 100, { date, checkedAt: early(date) }),
      ),
    ],
    cardStatements:
      start?.card?.billed === undefined
        ? []
        : [billRow("Everyday card", { amount: start.card.billed * 100 })],
    transactions: [
      entryRow("Shoes", {
        ...{ accountId: card, amount: 3_000_00, date: "2026-12-10", categoryId: food },
        enteredAt: early("2026-12-10"),
      }),
    ],
  }
}

export interface Played {
  bank: number
  card: number
  assumed: number[]
  left: number
}

/** What a screen shows of the card, in rupees. */
export function shown({ accounts, assumed, cards, today }: MoneySnapshot): Played {
  const holds = (id: string) =>
    (accounts.find(({ account }) => account.id === id)?.balance ?? Number.NaN) / 100
  const facts = cards.find(({ accountId }) => accountId === card)
  if (facts === undefined) throw new Error("no card")
  return {
    ...{ bank: holds(bank), card: holds(card) },
    assumed: assumed
      .filter((entry) => isGuess(entry, facts))
      .toSorted((a, b) => (a.date < b.date ? -1 : 1))
      .map(({ amount }) => amount / 100),
    left: (openBill(cardBills(facts, today))?.left ?? 0) / 100,
  }
}

/** Runs the job until there is nothing left for it to do. */
export async function runJob(app: MoneyApp): Promise<void> {
  for (let run = 0; (await app.assumeBills()).settled > 0; run++) {
    if (run > 4) throw new Error("the job never ends")
  }
  await app.makeStatements()
}

interface Told {
  /** What Undo asks for. */
  changeId: string | null
  /** What the screen promised and what is stored then, for what is typed or changed. */
  promised?: Played
  after?: Played
}

/** Tells a story to the app, step by step. */
export function teller(app: MoneyApp) {
  const ids = new Map([["shoes", idOf("Shoes")]])
  let count = 0
  const goTo = (day: DateKey) => {
    app.clock.today = day
    app.clock.now = Date.parse(`${day}T06:30:00Z`) + ++count
  }
  goTo("2027-01-12")

  const stored = async (name: string) => {
    const id = ids.get(name)
    const row = (await app.rows("transactions")).find((one) => one.id === id)
    if (row === undefined) throw new Error(`nothing is called ${name}`)
    return row
  }

  /** The bill of the day of a transfer, by its statement day. */
  const ownBill = async (entry: Entry): Promise<DateKey | undefined> => {
    const facts = (await app.snapshot()).cards.find(({ accountId }) => accountId === card)
    return facts && billOfDay(facts.bills, entry, facts)?.statementDate
  }

  /** Stores an entry, and looks whether the screen had promised what is stored then. */
  const save = async (
    input: EntryInput,
    before: Entry | null,
    /** What is said about the bill: that it is for it, that it is not, or nothing at first. */
    said: boolean | undefined,
  ) => {
    const snapshot = await app.snapshot()
    const entry: Entry = { ...entryFrom(input, before, knownFrom(snapshot)), goalId: null }
    const own = input.kind === "move" ? await ownBill(entry) : undefined
    const store = async (paysBill: DateKey | null | undefined) => {
      const { changeId } = await app.saveEntry({
        ...input,
        ...(paysBill !== undefined && { paysBill }),
      })
      const promised = withPaid(snapshot, { entry, before, match: null, paysBill })
      return { changeId, promised: shown(promised), after: shown(await app.snapshot()) }
    }
    if (said === false) return store(own === undefined ? undefined : null)
    if (said === true) return store(own)
    try {
      return await store(undefined)
    } catch (error) {
      if (!(error instanceof AppError) || !error.message.startsWith("This may be")) throw error
      return store(own)
    }
  }

  const change = async (details: {
    statementDay?: number
    dueDay?: number
    paidFromId?: string
  }) => {
    const {
      id,
      version,
      name,
      typeId,
      behaviour,
      colour,
      counts,
      card: terms,
      limit,
    } = await app.account("Everyday card")
    if (terms === null) throw new Error("no card")
    const input: AccountInput = {
      ...{ id, version, name, typeId, behaviour, colour, opening: null },
      details: { counts, ...terms, limit, ...details },
    }
    return app.saveAccount(input)
  }

  const look = async (day: DateKey, owed: number) => {
    const row = {
      ...checkRow("Everyday card", 0 - owed * 100, { date: day, checkedAt: app.clock.now }),
      ...{ id: newId(), version: 0 },
    }
    await app.commit.commit(
      [{ op: "insert", table: "balanceChecks", row }],
      { label: "Everyday card", undo: true },
      { ...app.clock, ...sameDevice, revision: await app.revision() },
    )
  }

  const tell = async (step: Step): Promise<Told> => {
    goTo("on" in step ? step.on : app.clock.today)
    if ("job" in step) await runJob(app)
    else if ("type" in step) {
      const { type, name, amount, date, checked } = step
      const isMove = type === "pay" || type === "other"
      const id = newId()
      const saved = await save(
        {
          ...{ id, version: 0, amount: amount * 100, date, note: "" },
          kind: isMove ? "move" : type === "buy" ? "out" : "back",
          accountId: isMove ? bank : card,
          toAccountId: isMove ? card : null,
          categoryId: isMove ? null : food,
          beforeCheck: (isMove ? checked?.bank : checked?.card) === true,
          toBeforeCheck: isMove && checked?.card === true,
        },
        null,
        isMove ? type === "pay" : undefined,
      )
      ids.set(name, id)
      return saved
    } else if ("fix" in step) {
      const row = await stored(step.fix)
      const { id, version, kind, toAccountId, note, categoryId } = row
      const accountId = step.from === "other" ? other : row.accountId
      const { beforeCheck, toBeforeCheck } = row
      const { amount = row.amount / 100, date = row.date, forBill } = step
      const isMoved = date !== row.date
      return save(
        {
          ...{ id, version, kind, accountId, toAccountId, note, categoryId, date },
          amount: amount * 100,
          beforeCheck: !isMoved && accountId === row.accountId && beforeCheck,
          toBeforeCheck: !isMoved && toBeforeCheck,
        },
        { ...row, goalId: null },
        forBill,
      )
    } else if ("remove" in step) {
      const { id, version } = await stored(step.remove)
      return app.removeEntry({ id, version })
    } else if ("notOut" in step) {
      return app.reopenBill({ cardId: card, statementDate: step.notOut })
    } else if ("terms" in step) return change(step.terms)
    else if ("payer" in step) return change({ paidFromId: step.payer ? bank : other })
    else if ("check" in step) await look(step.check.day, step.check.amount)
    else if ("statement" in step) {
      const later = await Promise.all((step.later ?? []).map(stored))
      return app.confirmStatement({
        ...{ accountId: card, statementDate: step.statement, amount: step.amount * 100 },
        nextBill: later.map(({ id }) => id),
      })
    }
    return { changeId: null }
  }
  return Object.assign(tell, {
    idOf: (name: string) => ids.get(name),
    /** Gives a name to an entry that came in another way. */
    call: (name: string, id: string) => void ids.set(name, id),
  })
}

const sameDevice = { timeZone: "Asia/Kolkata", deviceId: "phone", grant: null, generation: 0 }
