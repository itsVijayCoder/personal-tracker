import * as fc from "fast-check"
import {
  askedAbout,
  askedOf,
  billsToPay,
  type Draft,
  type DraftAction,
  draftOf,
  draftToPay,
  draftToPayBack,
  draftToPayLoan,
  draftToSettle,
  keypadOf,
  letsGo,
  missing,
  newDraft,
  reduceDraft,
  sendingOf,
  tooMuchPlanned,
  withDebt,
  withGoal,
} from "../../src/modules/entry/domain"
import {
  type AccountInput,
  type ListedAccount,
  type MoneyLists,
  type SeenEntry,
} from "../../src/modules/money/domain"
import { checkDraft, startDraft } from "../../src/modules/money/ui/account-draft"
import { checkForm, startCheck } from "../../src/modules/money/ui/check-form"
import {
  clearedLoans,
  debtOf,
  type Home,
  type MoneySnapshot,
  nextToPay,
  payingBack,
  planFor,
  repeatingIn,
} from "../../src/modules/timeline/domain"
import { checkItem, startItem } from "../../src/modules/timeline/ui/item-draft"
import { addDays } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { categoryOf, idOf } from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"

/* What somebody means to do, and what each form sends for it, by what its screen knew. */

export interface View {
  home: Home
  lists: MoneyLists
  entries: readonly SeenEntry[]
  clock: number
}

/** What a form would send, and every question that somebody had to answer before that. */
export interface Ready {
  asked: readonly string[]
  /** What it asked or offered of what is planned and of bills, and what was left standing. */
  said: ReadonlyMap<string, boolean>
  send: (app: MoneyApp) => Promise<{ changeId: string | null }>
}

export const [bank, savings, card] = [idOf("Main bank"), idOf("Savings"), idOf("Everyday card")]
export const loan = idOf("Bike loan")
const person = idOf("Ravi")
const write = (amount: number) => String(amount)

const places = fc.constantFrom(bank, bank, savings, card, loan, person)
/** Round ones, so that many are as much as something is, or has left. */
const amounts = fc.constantFrom(100_00, 400_00, 500_00, 1_000_00, 2_000_00, 9_000_00)
const spending = fc.constantFrom("Food", "Bills")
const near = fc.constantFrom(0, 0, 0, -1, -3, 2, 9)

const anyEntry = fc.record({
  ...{ mode: fc.constantFrom("out", "out", "in", "move", "move", "lent"), from: places },
  ...{ to: places, amount: amounts, category: spending, on: near, before: fc.boolean() },
  then: fc.constantFrom("once", "once", "once", "repeats", "comes back"),
  pays: fc.boolean(),
})
/** Money to a friend or from one, which the other device can turn round. */
const ofFriend = fc
  .record({
    ...{ one: anyEntry, gives: fc.boolean(), isBack: fc.boolean() },
  })
  .map(({ one, gives, isBack }) => ({
    ...{ ...one, mode: "move" as const, on: 0, then: isBack ? "comes back" : "once" },
    ...{ from: gives ? bank : person, to: gives ? person : bank },
  }))

export const intents = {
  entry: anyEntry,
  "change an entry": fc.record({
    ...{ which: fc.nat(4), before: fc.boolean(), pays: fc.boolean() },
    change: fc.oneof(
      fc.record({ amount: amounts }),
      fc.record({ on: fc.constantFrom(0, -1, -3) }),
      fc.record({ to: places }),
      fc.record({ from: places }),
    ),
  }),
  "delete an entry": fc.record({ which: fc.nat(4) }),
  "pay all": fc.record({
    ...{ what: fc.constantFrom("card", "loan", "person"), before: fc.boolean() },
    pays: fc.boolean(),
  }),
  "settle a date": fc.record({
    ...{ which: fc.nat(6), before: fc.boolean(), pays: fc.boolean() },
    amount: fc.option(amounts, { freq: 2 }),
  }),
  "skip a date": fc.record({ which: fc.nat(6) }),
  item: fc.record({
    which: fc.nat(6),
    change: fc.oneof(
      fc.record({ amount: amounts }),
      fc.record({ on: fc.integer({ min: 0, max: 30 }) }),
      fc.record({ from: fc.constantFrom(bank, savings, card) }),
      fc.record({ name: fc.constant("Another name") }),
    ),
  }),
  "end an item": fc.record({ which: fc.nat(6) }),
  account: fc.record({
    which: fc.constantFrom("Bike loan", "Bike loan", "Car loan", "Everyday card"),
    change: fc.oneof(
      fc.record({ payment: fc.constantFrom("400", "900") }),
      fc.record({ paymentDay: fc.constantFrom("5", "28") }),
      fc.record({ rate: fc.constantFrom("", "0", "12") }),
      fc.record({ paidFromId: fc.constantFrom(bank, savings) }),
      fc.record({ dueDay: fc.constantFrom("20", "27") }),
      fc.record({ name: fc.constant("Another name") }),
    ),
  }),
  "close an account": fc.record({
    which: fc.constantFrom("Bike loan", "Car loan", "Savings", "Everyday card"),
  }),
  "show it again": fc.record({ which: fc.constantFrom("Bike loan", "Car loan") }),
  plan: fc.record({ extra: fc.constantFrom(500_00, 1_000_00) }),
  "stop a payment": fc.record({ moves: fc.boolean() }),
  "move to a loan": fc.record({
    ...{ amount: fc.option(amounts), to: fc.constantFrom("Bike loan", "Car loan", null) },
  }),
  check: fc.record({
    ...{ of: fc.constantFrom(bank, bank, savings, card, loan, person), before: fc.boolean() },
    ...{ happened: fc.boolean() },
    holds: fc.constantFrom("as expected", 300, 12_000),
  }),
  "call it even": fc.record({}),
  goal: fc.record({
    does: fc.constantFrom("new", "terms", "hold", "end"),
    amount: fc.constantFrom(0, 500_00, 3_000_00),
  }),
} as const
type Intents = {
  [Form in keyof typeof intents]: (typeof intents)[Form] extends fc.Arbitrary<infer T> ? T : never
}
export type Form = keyof Intents
/** The same on both devices, as are the ids that a form gives. */
export type Intent = { [F in Form]: { form: F; means: Intents[F]; ids: readonly string[] } }[Form]

const intentOf = (form: Form, means: fc.Arbitrary<unknown>) =>
  means.map((one) => ({ form, means: one, ids: [newId(), newId()] }) as unknown as Intent)
const intent: fc.Arbitrary<Intent> = fc.oneof(
  ...(Object.keys(intents) as Form[]).map((form) => ({
    weight: ["entry", "pay all", "settle a date", "item", "check"].includes(form) ? 3 : 1,
    arbitrary: intentOf(form, intents[form]),
  })),
)
/** What both devices do. Some of it has to be about the same friend to say anything. */
export const pairs = fc.oneof(
  { weight: 5, arbitrary: fc.record({ other: intent, one: intent }) },
  {
    weight: 1,
    arbitrary: fc.record({ other: intentOf("entry", ofFriend), one: intentOf("entry", ofFriend) }),
  },
)
export const earlier = fc.array(intent, { maxLength: 2 })

const at = <T>(all: readonly T[], which: number): T | undefined => all[which % (all.length || 1)]

interface Says {
  before: boolean
  pays: boolean
  /** By who saw the form already. They say the same again of what was on it. */
  said?: Ready["said"]
}

/** Answers each question of the Add screen in turn, until it can be sent. */
function answered(
  start: Draft,
  { lists, home: { snapshot } }: View,
  says: Says,
): (Pick<Ready, "asked" | "said"> & { draft: Draft }) | null {
  const asked: string[] = []
  const said = new Map<string, boolean>()
  // As the screen does before each drawing.
  const filled = (draft: Draft) =>
    withGoal(withDebt(draft, { lists, snapshot }), { lists, snapshot })
  let draft = filled(start)
  const does = (action: DraftAction) => {
    draft = filled(reduceDraft(draft, action, lists))
  }
  for (let turn = 0; turn < 12; turn++) {
    if (missing(draft, lists, snapshot.today) !== null) return null
    if (tooMuchPlanned(draft, { lists, snapshot }, write) !== null) return null
    const { offers, bills, answered } = askedOf(draft, snapshot)
    if (answered !== null) return null
    said.clear()
    const actions = [
      ...offers.map(({ match, answer }) => ({
        ...{ what: `${match.item.seriesId} ${match.due}`, answer },
        ...{ question: `pays ${match.due} ${String(match.amount)}` },
        does: (is: boolean) => ({ do: "pays", match, is }) as const,
      })),
      ...bills.map((offer) => ({
        ...{ what: `bill ${offer.bill.statementDate}`, answer: offer.answer },
        question: `bill ${offer.bill.statementDate}`,
        does: (is: boolean) => ({ do: "paysBill", offer, is }) as const,
      })),
    ]
    // One after the other, as each answer can change what is asked next.
    const open = actions.find(({ what, answer }) => {
      const is = says.said?.get(what)
      if (answer !== null) said.set(what, answer === "yes")
      return answer === null || (is !== undefined && is !== (answer === "yes"))
    })
    if (open === undefined) break
    if (open.answer === null) asked.push(open.question)
    does(open.does(says.said?.get(open.what) ?? says.pays))
  }
  for (const { side } of askedAbout(draft, snapshot, lists)) {
    does({ do: "beforeCheck", side, is: says.before })
  }
  return { draft, asked, said }
}

function sent(draft: Draft, view: View, says: Says): Ready | null {
  const ready = answered(draft, view, says)
  if (ready === null) return null
  const { lists, home } = view
  // What was paid no more is asked about in a sheet of its own, which the last test is not about.
  const stops = letsGo(ready.draft, home.snapshot, { isDeleted: false })
  const bill = stops === null ? {} : { bill: says.pays ? "skipped" : "reopened" }
  const asked = [...ready.asked, ...(stops === null ? [] : ["lets go"])]
  const sending = sendingOf(ready.draft, lists, home.snapshot)
  return {
    ...{ asked, said: ready.said },
    send: (app) => {
      if (sending.as === "plan") return app.saveItem(sending.input)
      if (sending.as === "entry")
        return app.saveEntry({ ...sending.input, ...bill } as typeof sending.input)
      const input = { ...sending.input, entry: { ...sending.input.entry, ...bill } }
      return sending.as === "settle"
        ? app.settle(input as typeof sending.input)
        : app.payBill(input as typeof sending.input)
    },
  }
}

const only = (send: Ready["send"]): Ready => ({ asked: [], said: new Map(), send })

function entryForm({ means, ids }: Extract<Intent, { form: "entry" }>, view: View) {
  const { lists, home } = view
  const { mode, from, to, amount, category, on, then } = means
  const { today } = home.snapshot
  const kind = mode === "lent" ? "out" : mode
  const actions: DraftAction[] = [
    { do: "account", accountId: from },
    ...(mode === "move" ? [{ do: "to", accountId: to } as const] : []),
    ...(mode === "out" || mode === "lent"
      ? [{ do: "category", categoryId: categoryOf(category).id } as const]
      : []),
    ...(mode === "in" ? [{ do: "category", categoryId: categoryOf("Salary").id } as const] : []),
    ...(mode === "lent" ? [{ do: "payer", payer: { personId: person } } as const] : []),
    { do: "date", date: addDays(today, on) },
    ...(then === "repeats"
      ? [{ do: "repeat", repeat: { unit: "month", every: 1 } } as const]
      : then === "comes back"
        ? [{ do: "backOn", backOn: addDays(today, 20) } as const]
        : []),
  ]
  const empty = newDraft({ id: ids[0] ?? "", mode: kind, today }, lists)
  const typed = { ...empty, keypad: keypadOf(amount), filled: false }
  const draft = actions.reduce((now, action) => reduceDraft(now, action, lists), typed)
  // Nobody can say when something comes back that is not lent.
  return then === "comes back" && draft.backOn === null ? null : sent(draft, view, means)
}

function changedEntry(
  { means }: Extract<Intent, { form: "change an entry" }>,
  entry: SeenEntry | undefined,
  view: View,
) {
  if (entry === undefined) return null
  const { lists, home } = view
  const { change } = means
  const draft = draftOf(entry)
  const does = (action: DraftAction) => sent(reduceDraft(draft, action, lists), view, means)
  if ("amount" in change)
    return sent({ ...draft, keypad: keypadOf(change.amount), filled: false }, view, means)
  if ("on" in change) return does({ do: "date", date: addDays(home.snapshot.today, change.on) })
  if ("from" in change) return does({ do: "account", accountId: change.from })
  return draft.payer === null
    ? does({ do: "to", accountId: change.to })
    : does({ do: "payer", payer: null })
}

const named = ({ accounts }: MoneyLists, name: string) =>
  accounts.find(({ id }) => id === idOf(name))
const owedOn = ({ lists }: View) => 0 - (named(lists, "Everyday card")?.balance ?? 0)

function payAll({ means, ids }: Extract<Intent, { form: "pay all" }>, view: View, opened: View) {
  const { lists, home } = view
  const about = { id: ids[0] ?? "", today: home.snapshot.today }
  if (means.what === "card") {
    const [meant] = billsToPay(opened.home.snapshot)
    if (meant !== undefined) {
      const day = meant.statementDate
      const bill = billsToPay(home.snapshot).find(({ statementDate }) => statementDate === day)
      // It is for this bill and for no older one, or another amount would be filled in.
      const says = { ...means, pays: false }
      // The form says which account it leaves.
      const draft = bill && draftToPay({ ...bill, paidFromId: meant.paidFromId }, about)
      return draft === undefined ? null : sent(draft, view, says)
    }
    // With no bill it is what somebody saw that the card owed. What was bought since is still owed.
    const open = draftToPay({ cardId: card, paidFromId: bank, statementDate: null }, about)
    if (owedOn(opened) <= 0) return null
    return sent({ ...open, keypad: keypadOf(owedOn(opened)), paysOff: null }, view, means)
  }
  if (means.what === "loan") {
    const account = lists.accounts.find(({ id }) => id === loan)
    // The form says which account it leaves.
    const payer = named(opened.lists, "Bike loan")?.payment?.paidFromId ?? bank
    if (account === undefined) return null
    const draft = { ...draftToPayLoan(account, bank, about), accountId: payer }
    return sent(draft, view, means)
  }
  const open = lists.people.find(({ id }) => id === person)
  return open === undefined || open.balance === 0
    ? null
    : sent(draftToPayBack(open, lists, { ...about, how: "all" }), view, means)
}

/** What repeats or is planned, as the lists have it. */
const itemsOf = ({ home }: View) =>
  repeatingIn(home.snapshot).toSorted((one, two) =>
    `${one.item.name} ${one.next.due}`.localeCompare(`${two.item.name} ${two.next.due}`),
  )
const dueOf = (view: View) =>
  itemsOf(view).filter(({ next }) => next.due <= addDays(view.home.snapshot.today, 3))

function itemForm(
  { means: { change } }: Extract<Intent, { form: "item" }>,
  before: ReturnType<typeof itemsOf>[number] | undefined,
  { lists, home: { snapshot } }: View,
) {
  if (before === undefined || before.changesOn === null) return null
  const draft = {
    ...startItem(before),
    ...("amount" in change && { amount: String(change.amount / 100) }),
    ...("on" in change && { startsOn: addDays(snapshot.today, change.on) }),
    ...("from" in change && { accountId: change.from }),
    ...("name" in change && { name: change.name }),
  }
  const { input } = checkItem(draft, { before, lists, snapshot, write })
  return input && only((app) => app.saveItem(input))
}

function accountForm(
  { means }: Extract<Intent, { form: "account" }>,
  account: ListedAccount | undefined,
  { lists }: View,
) {
  if (account === undefined) return null
  const { input } = checkDraft({ ...startDraft(account, lists), ...means.change }, account, lists)
  return input && only((app) => app.saveAccount(input))
}

function moveForm(
  { means, ids }: Extract<Intent, { form: "move to a loan" }>,
  view: View,
  opened: View,
) {
  const { lists } = view
  const owed = owedOn(view)
  // What it says that the card owes is what is meant.
  const amount = means.amount ?? owedOn(opened)
  const into = means.to === null ? undefined : named(lists, means.to)
  if (amount <= 0 || amount > owed || (means.to !== null && into?.closed !== false)) return null
  const [id = "", fresh = ""] = ids
  const type = lists.types.find(({ behaviour }) => behaviour === "loan")
  const made = {
    ...{ ...startDraft(null, lists, type), id: fresh, name: "Card loan", opening: "0" },
    ...{ rate: "12", payment: "500", paymentDay: "5", paidFromId: bank },
  }
  const newLoan: AccountInput | null =
    into === undefined ? checkDraft(made, null, lists).input : null
  if (into === undefined && newLoan === null) return null
  return only((app) =>
    app.moveToLoan({ id, cardId: card, amount, loanId: into?.id ?? fresh, newLoan }),
  )
}

/** Answers the rows as they come, and each that has to be answered. */
function checkOf(
  { means, ids }: Extract<Intent, { form: "check" }>,
  { home: { snapshot }, clock }: View,
): Ready | null {
  const state = snapshot.accounts.find(({ account }) => account.id === means.of)
  if (state === undefined) return null
  const owes = [card, loan].includes(means.of)
  const about = { accountId: means.of, owes }
  const figure = (expected: number) =>
    String(means.holds === "as expected" ? (owes ? 0 - expected : expected) / 100 : means.holds)
  const asked: string[] = []
  let draft = startCheck(ids[0] ?? "")
  const first = checkForm(snapshot, about, draft, clock)
  draft = { ...draft, figure: figure(first.expected) }
  for (let turn = 0; turn < 20; turn++) {
    const { rows, offered, input, problem } = checkForm(snapshot, about, draft, clock)
    if (problem !== null) return null
    const open = rows.find(({ answer }) => answer === null)
    const other = rows.find(({ key, other }) => other !== null && draft.before[key] === undefined)
    if (open !== undefined) {
      asked.push(`${open.due} ${String(open.amount)}`)
      draft = { ...draft, happened: { ...draft.happened, [open.key]: means.happened } }
    } else if (other !== undefined)
      draft = { ...draft, before: { ...draft.before, [other.key]: means.before } }
    else if (offered?.answer === null) {
      const { accountId, amount } = offered
      asked.push("cash")
      draft = { ...draft, withdrawal: { yes: means.before, accountId, amount } }
    } else if (input !== null) {
      return { asked, said: new Map(), send: (app) => app.checkBalance(input) }
    } else return null
  }
  return null
}

function evenForm({ ids }: { ids: readonly string[] }, { home: { snapshot } }: View) {
  const balance = snapshot.accounts.find(({ account }) => account.id === person)?.balance ?? 0
  if (balance === 0) return null
  const planned = payingBack(snapshot, { id: person, balance })
  const categoryId = categoryOf(balance > 0 ? "Food" : "Salary").id
  return only((app) =>
    app.settlePerson({
      ...{ id: ids[0] ?? "", personId: person, balance, categoryId },
      ends: planned.map(({ item, due }) => ({ itemId: item.id, due, amount: item.amount })),
    }),
  )
}

function goalForm({ means, ids }: Extract<Intent, { form: "goal" }>, { lists }: View) {
  const { does, amount } = means
  const { free } = lists.setAside
  const [id = ""] = ids
  if (does === "new") {
    if (amount > free) return null
    const terms = { name: "New phone", target: 9_000_00, monthly: 500_00 }
    return only((app) => app.saveGoal({ id, version: 0, ...terms, opening: amount }))
  }
  const goal = lists.goals.find(({ ended }) => !ended)
  if (goal === undefined) return null
  const { version, name, holds, short, monthly } = goal
  if (does === "end") return only((app) => app.endGoal({ id: goal.id, version }))
  if (does === "terms")
    return only((app) =>
      app.saveGoal({ id: goal.id, version, name, target: 7_000_00 + amount, monthly }),
    )
  if (amount === holds || amount - holds > free) return null
  return only((app) =>
    app.correctGoals({ goals: [{ id, goalId: goal.id, was: holds - short, now: amount }] }),
  )
}

function stopForm({ moves }: { moves: boolean }, snapshot: MoneySnapshot) {
  const [cleared] = clearedLoans(snapshot)
  if (cleared === undefined) return null
  const next = moves ? nextToPay(debtOf(snapshot)) : null
  const to =
    next?.state == null || next.payerId === null
      ? null
      : { loanId: next.id, was: next.state.payment, payerId: next.payerId }
  return only((app) => app.endLoanPayment({ loanId: cleared.id, amount: cleared.amount, to }))
}

/**
 * What is sent for what somebody means. Null where the screen does not offer it, or lets nobody save
 * it. `opened` is what there was to choose from as the form was opened, and `said` what was answered.
 */
export function readyFor(
  given: Intent,
  view: View,
  opened: View,
  said?: Ready["said"],
): Ready | null {
  const one = { ...given, means: { ...given.means, said } } as Intent
  const { home, lists } = view
  const { snapshot } = home
  const entryNow = (which: number) => {
    const id = at(opened.entries, which)?.id
    return view.entries.find((entry) => entry.id === id)
  }
  const itemNow = (which: number, from: typeof itemsOf) => {
    const series = at(from(opened), which)?.item.seriesId
    return itemsOf(view).find(({ item }) => item.seriesId === series)
  }
  /** The same date, and not the next one of it. */
  const dateNow = (which: number) => {
    const was = at(dueOf(opened), which)
    const now = itemNow(which, dueOf)
    return was !== undefined && now?.next.due === was.next.due ? now : undefined
  }
  switch (one.form) {
    case "entry":
      return entryForm(one, view)
    case "change an entry":
      return changedEntry(one, entryNow(one.means.which), view)
    case "delete an entry": {
      const entry = entryNow(one.means.which)
      if (entry === undefined) return null
      const { id, version } = entry
      const stops = letsGo(draftOf(entry), snapshot, { isDeleted: true })
      const bill = stops === null ? {} : { bill: "skipped" as const }
      return {
        ...{ asked: stops === null ? [] : ["lets go"], said: new Map() },
        send: (app) => app.removeEntry({ id, version, ...bill }),
      }
    }
    case "pay all":
      return payAll(one, view, opened)
    case "settle a date": {
      const found = dateNow(one.means.which)
      if (found === undefined || found.item.since !== null) return null
      const { item, due } = found.next
      const { amount } = one.means
      const { today } = snapshot
      const about = { id: one.ids[0] ?? "", due, date: today, amount: item.amount }
      const from = at(dueOf(opened), one.means.which)?.next.item.accountId ?? item.accountId
      // The form says which account it leaves, or arrives in.
      const draft = draftToSettle({ ...item, accountId: from }, about, snapshot)
      const typed =
        amount === null ? {} : { keypad: keypadOf(amount), filled: false, paysOff: null }
      return sent({ ...draft, ...typed }, view, one.means)
    }
    case "skip a date": {
      const found = dateNow(one.means.which)
      if (found === undefined || found.item.since !== null) return null
      const { item, due } = found.next
      return only((app) => app.settle({ itemId: item.id, date: due, result: "skipped" }))
    }
    case "item":
      return itemForm(one, itemNow(one.means.which, itemsOf), view)
    case "end an item": {
      const found = itemNow(one.means.which, itemsOf)
      if (!found?.goesOn) return null
      const { item, details } = found
      return only((app) => app.endItem({ id: item.id, version: details.version }))
    }
    case "account":
      return accountForm(one, named(lists, one.means.which), view)
    case "close an account": {
      const account = named(lists, one.means.which)
      if (account === undefined || account.closed || account.stops.length > 0) return null
      const { id, version } = account
      return only((app) => app.closeAccount({ id, version, insteadId: null }))
    }
    case "show it again": {
      const account = named(lists, one.means.which)
      if (!account?.closed) return null
      const { id, version } = account
      return only((app) => app.reopenAccount({ id, version }))
    }
    case "plan": {
      const meant = planFor(debtOf(opened.home.snapshot), one.means.extra)
      const plan = planFor(debtOf(snapshot), one.means.extra)
      if (meant === null || plan === null) return null
      const { loan: to, was, payerId, from } = plan
      const { now } = meant
      // It says what the loan gets each month, which is what is meant.
      if (to.id !== meant.loan.id || now === was) return null
      return only((app) => app.saveLoanPlan({ loanId: to.id, was, now, payerId, from }))
    }
    case "stop a payment":
      return stopForm(one.means, snapshot)
    case "move to a loan":
      return moveForm(one, view, opened)
    case "check":
      return checkOf(one, view)
    case "call it even":
      return evenForm(one, view)
    case "goal":
      return goalForm(one, view)
  }
}
