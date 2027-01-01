import { next, type PlainAnswer, type PlainFacts, plainCard } from "../card-bills/plain-card"

/*
 * A second answer to what a check of a balance does, from the text of the rule and from nothing in
 * `src`. It is slow and plain on purpose, so that a reader can hold it beside the text: spec 5,
 * "Checking the balance". Amounts are in rupees, and what is owed is below zero.
 */

type Day = PlainFacts["today"]

type Kind = "bank" | "cash" | "savings" | "card" | "loan" | "person"
interface PlainAccount {
  kind: Kind
  /** The last figure that somebody read, and the minute of the day at which it was typed. */
  read: { day: Day; amount: number; typed: number }
}
/** Money that went from one account to another. Null is the world outside. */
interface Move {
  from: string | null
  to: string | null
  amount: number
  day: Day
  typed: number
  /** The accounts whose figure of that day had it already. */
  heldBy: readonly string[]
}
/** Something planned, once. */
interface Plan {
  name: string
  from: string | null
  to: string | null
  amount: number
  due: Day
  /**
   * `waits` is what somebody said has not happened yet, and time does nothing about it. `skipped` is
   * never paid: a payment of a loan that owed nothing.
   */
  is: "open" | "assumed" | "waits" | "done" | "skipped"
}
export interface PlainWorld {
  today: Day
  typed: number
  accounts: Readonly<Record<string, PlainAccount>>
  moves: readonly Move[]
  plans: readonly Plan[]
  /** What an assumed or settled plan did, by its name. */
  paid: Readonly<Record<string, Move>>
  card: {
    name: string
    payer: string
    statementDay: number
    dueDay: number
    reads: PlainFacts["checks"]
    notOut: readonly Day[]
  }
}

export interface PlainRow {
  name: string
  due: Day
  amount: number
  happened: boolean
  must: boolean
  /** The other account, when it was read today. */
  asks: string | null
  /** What it would do to the account that is read. */
  change: number
}
export interface PlainAnswers {
  /** By the name of the row and its day. */
  happened: Readonly<Record<string, boolean>>
  before: Readonly<Record<string, boolean>>
  withdrawal: boolean
}

/** What was typed about a day that is over comes after everything that was read on it. */
const typedFor = (day: Day, { today, typed }: PlainWorld): number => (day < today ? 1_440 : typed)

export const nameOf = ({ name, due }: Pick<PlainRow, "name" | "due">) => `${name} ${due}`

const allMoves = ({ moves, paid }: PlainWorld): Move[] => [...moves, ...Object.values(paid)]

const cards = new WeakMap<PlainWorld, PlainAnswer>()

/** The card as its own plain version has it: what is assumed for its bills, and what is left. */
function cardIn(world: PlainWorld): PlainAnswer {
  const known = cards.get(world)
  if (known !== undefined) return known
  const { today, card } = world
  const found = plainCard({
    today,
    terms: [
      {
        ...{ from: "2026-01-01", statementDay: card.statementDay, dueDay: card.dueDay },
        isPaidByBank: true,
      },
    ],
    entries: allMoves(world)
      .filter(({ from, to, day }) => (from === card.name || to === card.name) && day <= today)
      .map(({ to, amount, day, typed, heldBy }) => ({
        ...{ what: to === card.name ? "was paid to it" : "bought", amount, day, typed },
        ...{ isForElse: false, isInCheck: heldBy.includes(card.name), isInBankCheck: false },
        leftOutOf: null,
      })),
    ...{ checks: card.reads, confirmed: [], notOut: card.notOut },
    bank: { day: today, amount: 0, typed: 0, typedOn: today },
  })
  cards.set(world, found)
  return found
}

/** What an account holds: the last figure, and what moved after it. */
export function holds(world: PlainWorld, name: string): number {
  const { accounts, card, today } = world
  const account = accounts[name]
  if (account === undefined) throw new Error(`no account ${name}`)
  if (account.kind === "card") return cardIn(world).card
  const { day, amount, typed } = account.read
  const since = allMoves(world).filter(
    (move) =>
      move.day <= today &&
      (move.day > day || (move.day === day && move.typed > typed && !move.heldBy.includes(name))),
  )
  const moved = since.reduce(
    (sum, move) => sum + (move.to === name ? move.amount : move.from === name ? -move.amount : 0),
    amount,
  )
  // An assumed payment is made when its day is over, so a look on that day has not seen it.
  const ofBills = card.payer === name ? billsTaken(world).filter((bill) => bill.day >= day) : []
  return ofBills.reduce((sum, bill) => sum - bill.amount, moved)
}

export const leftOnBill = (world: PlainWorld): number => cardIn(world).left
export const billsTaken = (world: PlainWorld) => cardIn(world).assumed

/** Every bill of the card whose statement day is over, the last one first. */
export function billsOut({ today, card: { statementDay, dueDay } }: PlainWorld) {
  const isDay = (day: Day, wanted: number) => Number(day.slice(8)) === wanted
  const all: { day: Day; due: Day; end: Day }[] = []
  for (let day = next(today, -1); all.length < 4; day = next(day, -1)) {
    if (!isDay(day, statementDay)) continue
    let due = next(day, 1)
    while (!isDay(due, dueDay)) due = next(due, 1)
    // It is on the next statement that comes when it is due, and never sooner than a week.
    let end = due > next(day, 7) ? due : next(day, 7)
    while (!isDay(end, statementDay)) end = next(end, 1)
    all.push({ day, due, end })
  }
  return all
}

/** The last two bills, as each starts where the one before ends. */
function lastTwo(world: PlainWorld) {
  const facts = billsOut(world)
  const newest = facts[0]
  const older = facts.find(({ end }) => end === newest?.day)
  return [older, newest].filter((bill) => bill !== undefined)
}

/** Money comes in from outside, or from an account that is not for spending into one that is. */
function needsPerson({ accounts }: PlainWorld, { from, to }: Pick<Plan, "from" | "to">): boolean {
  const isToSpend = (name: string | null) =>
    name !== null && (accounts[name]?.kind === "bank" || accounts[name]?.kind === "cash")
  return from === null || (to !== null && isToSpend(to) && !isToSpend(from))
}

/**
 * What a payment on a day really takes. A loan takes no more than was owed on it at the end of that
 * day and of any day since, as what was paid since came in its place.
 */
function taken(world: PlainWorld, { to, amount }: Pick<Plan, "to" | "amount">, on: Day): number {
  const loan = to === null ? undefined : world.accounts[to]
  if (to === null || loan?.kind !== "loan") return amount
  let least = amount
  // Of the days before its last figure nothing is known.
  for (let day = on < loan.read.day ? world.today : on; day <= world.today; day = next(day, 1)) {
    const moves = allMoves(world).filter((move) => move.day <= day)
    least = Math.min(least, 0 - holds({ ...world, moves, paid: {} }, to))
  }
  return Math.max(0, least)
}

/** Of one day a loan grows first, and is then paid from money to spend before other money. */
function turnOf({ accounts }: PlainWorld, { from }: Plan): number {
  const kind = from === null ? undefined : accounts[from]?.kind
  return kind === "loan" ? 0 : kind === "bank" || kind === "cash" ? 1 : 2
}

const billOn = (world: PlainWorld, day: Day) =>
  lastTwo(world).find((bill) => day > bill.day && day <= bill.end)

/** A transfer to the card that may be for a bill that was taken as paid. */
function isInDoubt(world: PlainWorld, to: string | null, day: Day): boolean {
  const [known, own] = [lastTwo(world), billOn(world, day)]
  if (to !== world.card.name || own === undefined) return false
  const isTaken = (due: Day) => billsTaken(world).some((bill) => bill.day === due)
  return known.some(
    (bill) => isTaken(bill.due) && bill.day <= own.day && !(bill.day === own.day && day <= own.due),
  )
}

/** One that somebody has to say more about, or that is for no bill that is known. */
const isUnclear = (world: PlainWorld, to: string | null, day: Day): boolean =>
  isInDoubt(world, to, day) || (to === world.card.name && billOn(world, day) === undefined)

const withPlan = (world: PlainWorld, plan: Plan, is: Plan["is"], move?: Move): PlainWorld => {
  const others = Object.fromEntries(Object.entries(world.paid).filter(([of]) => of !== plan.name))
  return {
    ...world,
    plans: world.plans.map((one) => (one.name === plan.name ? { ...one, is } : one)),
    paid: move === undefined ? others : { ...others, [plan.name]: move },
  }
}

/** The world once time has settled what was due before today: always the first that takes anything. */
export function timePassed(world: PlainWorld): PlainWorld {
  const [plan] = world.plans
    .filter(({ is, due }) => is === "open" && due < world.today)
    .filter((late) => !needsPerson(world, late) && taken(world, late, late.due) > 0)
    .toSorted((a, b) => {
      if (a.due !== b.due) return a.due < b.due ? -1 : 1
      return turnOf(world, a) - turnOf(world, b) || (a.name < b.name ? -1 : 1)
    })
  if (plan === undefined) return world
  const { from, to, due: day } = plan
  // The morning after it was missed, so nobody can say any more what it paid.
  const isLate = to === world.card.name && day < next(world.today, -1)
  if (isLate || isInDoubt(world, to, day)) return timePassed(withPlan(world, plan, "waits"))
  const amount = taken(world, plan, day)
  const move = { from, to, amount, day, typed: typedFor(day, world), heldBy: [] }
  return timePassed(withPlan(world, plan, "assumed", move))
}

interface Row extends PlainRow {
  of: Plan | { bill: Day }
  from: string | null
  to: string | null
  day: Day
  isFar: boolean
}

const changeFor = (name: string, { to, amount }: Pick<Move, "to" | "amount">) =>
  to === name ? amount : -amount

/** All that may not agree with the figure. */
function rowsIn(world: PlainWorld, name: string, off: number): Row[] {
  const { today, card, accounts, plans, paid } = world
  const recently = next(today, -5)
  const asks = (from: string | null, to: string | null, day: Day) => {
    const other = from === name ? to : from
    return other !== null && accounts[other]?.read.day === day ? other : null
  }
  const found: Omit<Row, "must">[] = []
  for (const plan of plans) {
    const { from, to, due } = plan
    if (from !== name && to !== name) continue
    if (plan.is === "assumed" && due >= recently) {
      const amount = paid[plan.name]?.amount ?? 0
      const change = changeFor(name, { to, amount })
      const own = { name: plan.name, due, amount, happened: true, asks: null, of: plan }
      found.push({ ...own, from, to, day: due, change, isFar: false })
    }
    if ((plan.is === "open" || plan.is === "waits") && due <= next(today, 5)) {
      const wasRead = [from, to].some(
        (one) => one !== null && (accounts[one]?.read.day ?? "") > due,
      )
      const day = to === name && due < today && !wasRead ? due : today
      const amount = taken(world, plan, day)
      if (amount === 0 || isUnclear(world, to, day)) continue
      const change = changeFor(name, { to, amount })
      const own = { name: plan.name, due, amount, happened: false, asks: asks(from, to, day) }
      found.push({ ...own, of: plan, from, to, day, change, isFar: due > today })
    }
  }
  if (name === card.name || name === card.payer) {
    const [from, to] = [card.payer, card.name]
    const left = leftOnBill(world)
    const newest = lastTwo(world).at(-1)
    if (left > 0 && newest !== undefined) {
      const about = { name: to, due: newest.due, amount: left, happened: false }
      const change = changeFor(name, { to, amount: left })
      const own = { ...about, asks: asks(from, to, today), of: { bill: newest.day } }
      found.push({ ...own, from, to, day: today, change, isFar: false })
    }
    for (const { day: due, amount } of billsTaken(world)) {
      const bill = lastTwo(world).find((one) => one.due === due)
      if (bill === undefined) continue
      const own = { name: to, due, amount, happened: true, asks: null, of: { bill: bill.day } }
      const change = changeFor(name, { to, amount })
      found.push({ ...own, from, to, day: due, change, isFar: due < recently })
    }
  }
  return found.map((row) => {
    const mistake = row.happened ? -row.change : row.change
    const isSameWay = (off > 0 && mistake > 0) || (off < 0 && mistake < 0)
    return { ...row, must: isSameWay && Math.abs(off) >= Math.abs(mistake) / 2 }
  })
}

/** Those that are shown, in the order in which they are asked. */
function shownOf(rows: readonly Row[], cardName: string): Row[] {
  const near = rows.filter(({ isFar, must }) => !isFar || must)
  const isPlanned = near.some((row) => !("bill" in row.of) && !row.happened && row.to === cardName)
  return near
    .filter((row) => !("bill" in row.of) || row.happened || !isPlanned)
    .toSorted((a, b) =>
      a.change < 0 === b.change < 0 ? (a.due < b.due ? -1 : 1) : a.change < 0 ? -1 : 1,
    )
}

export function rowsToAnswer(world: PlainWorld, name: string, figure: number): PlainRow[] {
  const now = timePassed(world)
  return shownOf(rowsIn(now, name, figure - holds(now, name)), world.card.name).map(
    ({ name, due, amount, change, happened, must, asks }) => ({
      ...{ name, due, amount, change, happened, must, asks },
    }),
  )
}

const paidBill = (world: PlainWorld, move: Move): PlainWorld => ({
  ...world,
  moves: [...world.moves, move],
})
const notOut = (world: PlainWorld, bill: Day): PlainWorld => ({
  ...world,
  card: { ...world.card, notOut: [...world.card.notOut, bill] },
})

/** The world once each answer that is not what the app believed is a fact. */
function answered(
  world: PlainWorld,
  name: string,
  rows: readonly Row[],
  { happened, before }: PlainAnswers,
  isInFigure: boolean,
): PlainWorld {
  const before_ = timePassed(world)
  // `believed` has what the app takes as paid once every payment to the card is known.
  let [now, asIf, believed] = [world, before_, before_]
  // What is over is settled before anything that is said now counts. Else that would decide about it.
  for (const plan of before_.plans) {
    const isOpen = world.plans.some((one) => one.name === plan.name && one.is === "open")
    if (isOpen && plan.is !== "open") now = withPlan(now, plan, plan.is, before_.paid[plan.name])
  }
  // A payment of a loan that found nothing to pay by then is not missing from the new figure.
  const spoken = rows.filter((row) => (happened[nameOf(row)] ?? row.happened) !== row.happened)
  const others = spoken.map(({ from, to }) => (from === name ? to : from))
  const gave = spoken.filter((row) => !row.happened).map(({ from }) => from)
  const isTouched = (one: string | null) => one !== null && (one === name || others.includes(one))
  const isSaid = ({ name: plan, due }: Plan) =>
    rows.some((row) => {
      const said = happened[nameOf(row)] ?? row.happened
      return row.name === plan && row.due === due && said !== row.happened
    })
  for (const plan of before_.plans) {
    const isOver = plan.due < world.today && (plan.is === "open" || plan.is === "waits")
    if (!isOver || !isTouched(plan.to)) continue
    // Time does nothing about what waits. Only a new figure of the loan itself has it already, and
    // what the loan gave was never to be paid back by it.
    if (plan.is === "waits" && plan.to !== name && !gave.includes(plan.to ?? "")) continue
    if (taken(before_, plan, plan.due) === 0 && !isSaid(plan)) now = withPlan(now, plan, "skipped")
  }
  const both = (change: (one: PlainWorld) => PlainWorld) => {
    now = change(now)
    asIf = change(asIf)
  }
  const spokenOf: Day[] = []
  for (const row of rows) {
    const said = happened[nameOf(row)] ?? row.happened
    if (said === row.happened) continue
    const { from, to, day, of } = row
    if ("bill" in of) spokenOf.push(of.bill)
    if (row.happened) {
      both((one) => ("bill" in of ? notOut(one, of.bill) : withPlan(one, of, "waits")))
      continue
    }
    const other = from === name ? to : from
    const heldByOther = before[nameOf(row)] === true && other !== null ? [other] : []
    const amount = "bill" in of ? row.amount : Math.min(row.amount, taken(asIf, { ...of, to }, day))
    if (amount === 0) continue
    const move = { from, to, amount, day, typed: typedFor(day, world), heldBy: heldByOther }
    const made = (one: PlainWorld, payment = move) =>
      "bill" in of ? paidBill(one, payment) : withPlan(one, of, "done", payment)
    // Only what is stored says that the new figure had it. A loan would else seem to owe it still.
    const isHeld = isInFigure && day === world.today
    now = made(now, isHeld ? { ...move, heldBy: [name, ...heldByOther] } : move)
    asIf = made(asIf)
    if (to === world.card.name) believed = made(believed)
  }
  // Nothing else is planned or taken as paid than before: not a bill either that nobody spoke of.
  // Only a payment that somebody made takes the place of the one that the app took for made, and what
  // it leaves unpaid is taken as paid by nobody.
  for (const bill of lastTwo(world)) {
    if (spokenOf.includes(bill.day)) continue
    const [first = 0, then = 0, is = 0] = [before_, believed, asIf].map(
      (one) => billsTaken(one).find(({ day }) => day === bill.due)?.amount,
    )
    const was = Math.min(first, then)
    if (is === was) continue
    const { payer: from, name: to } = world.card
    both((one) =>
      was === 0
        ? notOut(one, bill.day)
        : paidBill(one, {
            ...{ from, to, amount: was, day: bill.due, heldBy: [] },
            typed: typedFor(bill.due, world),
          }),
    )
  }
  return isInFigure ? now : asIf
}

export interface PlainOutcome {
  world: PlainWorld
  gap: number
  /** The cash account that is short and what may have gone there. */
  offered: { to: string; amount: number } | null
}

/** What is so once somebody has read an account and answered. */
export function plainCheck(
  world: PlainWorld,
  name: string,
  figure: number,
  answers: PlainAnswers,
): PlainOutcome {
  const { today, typed } = world
  const passed = timePassed(world)
  const rows = shownOf(rowsIn(passed, name, figure - holds(passed, name)), world.card.name)
  const expected = answered(world, name, rows, answers, false)
  const missing = holds(expected, name) - figure

  const kind = world.accounts[name]?.kind
  const [short] = Object.keys(world.accounts)
    .filter((one) => world.accounts[one]?.kind === "cash" && holds(expected, one) < 0)
    .toSorted((a, b) => holds(expected, a) - holds(expected, b))
  const mayBeCash = missing > 0 && (kind === "bank" || kind === "savings")
  const offered = mayBeCash && short !== undefined ? { to: short, amount: missing } : null

  let after = answered(world, name, rows, answers, true)
  const isTaken = offered !== null && answers.withdrawal
  if (isTaken) {
    const isCounted = world.accounts[offered.to]?.read.day === today
    const day = isCounted ? today : next(today, -1)
    const heldBy = isCounted ? [name] : []
    after = paidBill(after, { from: name, ...offered, day, typed: typedFor(day, world), heldBy })
  }
  const account = after.accounts[name]
  if (account === undefined) throw new Error(`no account ${name}`)
  const read = { day: today, amount: figure, typed }
  return {
    gap: isTaken ? 0 : 0 - missing,
    offered,
    world: {
      ...after,
      typed: typed + 1,
      accounts: { ...after.accounts, [name]: { ...account, read } },
      ...(account.kind === "card" && {
        card: {
          ...after.card,
          reads: [...after.card.reads, { day: today, amount: -figure, typed, typedOn: today }],
        },
      }),
    },
  }
}
