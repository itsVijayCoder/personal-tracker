import { findCards } from "../../src/modules/decisions/domain"
import { billsToPay, cashToExplain, usualBank } from "../../src/modules/entry/domain"
import {
  againstLastMonth,
  cardBills,
  daysOf,
  howPaid,
  monthDays,
  nextBill,
  openBill,
  overTime,
  wealthIn,
  whereItGoes,
} from "../../src/modules/money/domain"
import {
  ahead,
  billsToCome,
  comingIn,
  debtOf,
  expectedIn,
  nextPayment,
  openPeople,
  payingBack,
  payoffWith,
  planBar,
  planFor,
  project,
  repeatingIn,
  safeToSpend,
} from "../../src/modules/timeline/domain"
import { rupees } from "../../src/shared/money"
import type { MoneyApp } from "../memory/money-app"

/** Nothing extra, one step of the slider, and its end. */
const extras = [0, 1_000, 20_000].map(rupees)

/**
 * Works out all that the pages show, by the functions that they call. It fails where a page would not
 * open. Whether a figure is right is for others to say.
 */
export async function everyPageOpens(app: MoneyApp): Promise<void> {
  const [lists, home] = [await app.lists(), await app.home()]
  const { snapshot } = home
  const { today } = snapshot
  const days = project(snapshot)

  // Home: the figure and the sky, the questions, what comes, and each day of the strip.
  ahead(snapshot)
  findCards(home, String)
  comingIn(days, snapshot)
  for (const day of days) comingIn([day], snapshot)

  // Plan: the bar, the people, what repeats, the loans, and the slider with its button.
  planBar(safeToSpend(snapshot))
  repeatingIn(snapshot)
  billsToPay(snapshot)
  const debt = debtOf(snapshot)
  for (const extra of extras) {
    payoffWith(snapshot, extra)
    planFor(debt, extra)
  }
  for (const person of openPeople(snapshot)) payingBack(snapshot, person)

  // Spending, Income and the months before.
  const history = await app.history({ months: 6 })
  for (const { start } of [...history.months.slice(-2)]) {
    const view = await app.month({ start })
    monthDays(view)
    billsToCome(snapshot.items, today, view.month.end)
    againstLastMonth(view)
    howPaid(view.totals)
    whereItGoes(view.totals)
  }
  expectedIn(days)

  // Accounts, and the page of each account, card and loan.
  const all = [...lists.accounts, ...lists.people]
  wealthIn(all)
  overTime(history, lists)
  cashToExplain(lists)
  usualBank(lists)
  const payoffs: unknown[] = []
  for (const account of lists.accounts) {
    const { id, card, balance } = account
    await app.oneAccount({ id })
    // A loan: when it is gone at its own payment, and what leaves next.
    payoffs.push(debt.loans.find((loan) => loan.id === id)?.alone)
    nextPayment(snapshot, id)
    // A card: its bill that is out, and the one that still grows.
    const facts = snapshot.cards.find(({ accountId }) => accountId === id)
    if (card === null || facts === undefined) continue
    const left = openBill(cardBills(facts, today))?.left ?? 0
    nextBill({ card }, facts, { owed: Math.max(0, 0 - balance), left }, today)
  }

  // Activity: the entries of all, and of each account.
  for (const show of ["all" as const, ...all.map(({ id }) => id)]) {
    const page = await app.entries({ show, search: "", amounts: "shown" })
    daysOf(page.entries, page.next === null)
  }
}
