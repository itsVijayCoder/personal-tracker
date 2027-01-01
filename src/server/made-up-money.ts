import {
  makeAssumeBills,
  makeCheckBalance,
  makeGetAccount,
  makeGetCategory,
  makeConfirmStatement,
  makeEndItem,
  makeGetHistory,
  makeGetMonth,
  makePayBill,
  makeSaveEntry,
  makeSaveItem,
  makeSettle,
  makeStatements,
  type StoredLists,
} from "@/modules/money/application"
import {
  type EntryInput,
  moneyContracts,
  type StoredAccount,
  type StoredCheck,
  type StoredEntry,
} from "@/modules/money/domain"
import { makeGetHome } from "@/modules/timeline/application"
import type { StoredItem, StoredSettlement } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Context } from "@/shared/use-case"

/*
 * Rows that belong to nobody: a bank that pays a card and a rent, both taken as paid, a friend who is
 * paid back soon and has a part of it, and an entry that turns out to be the real payment. What is
 * changed is there already, as nothing new can be given an id while a Worker starts.
 */

const today: DateKey = "2026-01-12"
const context: Context = {
  ...{ now: 0, today, timeZone: "UTC", deviceId: null, grant: null },
  ...{ revision: 0, generation: 0 },
}
const row = (id: string) => ({ id, version: 1, updatedAt: 0 })
const named = (name: string) => ({ ...row(name), name, nameKey: name, position: 0 })

const account = (name: string, change: Partial<StoredAccount>): StoredAccount => ({
  ...{ ...named(name), holder: "me", typeId: "spend", behaviour: "spend", colour: "ink" },
  ...{ counts: true, closedAt: null, statementDay: null, dueDay: null, limit: null },
  ...{ paidFromId: null, ...change },
})
const entry = (id: string, change: Partial<StoredEntry>): StoredEntry => ({
  ...{ ...row(id), kind: "out", accountId: "bank", toAccountId: null, amount: 100, date: today },
  ...{ enteredAt: 0, note: "", categoryId: "house", goalId: null, itemId: null },
  ...{ assumed: false },
  ...{
    beforeCheck: false,
    toBeforeCheck: false,
    nextBill: false,
    notForBill: false,
    clientId: null,
    personSince: null,
  },
  ...change,
})
const check = (accountId: string, change: Partial<StoredCheck> = {}): StoredCheck => ({
  ...{ ...row(`check of ${accountId}`), accountId, amount: 0, date: "2025-12-20" },
  ...{ checkedAt: 0, gap: 0, ofStatement: false, ...change },
})

const toCard = { kind: "move", toAccountId: "card", categoryId: null } as const
const typed = entry("typed", {})
const paidCard = entry("card paid", {
  ...{ ...toCard, date: "2026-01-08", assumed: true },
  enteredAt: Date.UTC(2026, 0, 9),
})
const paidRent = entry("rent paid", { date: "2026-01-05", itemId: "rent", assumed: true })
const bought = entry("bought", { accountId: "card", date: "2025-12-19" })
const rent: StoredItem = {
  ...{ ...row("rent"), seriesId: "rent", entryKind: "out", label: "bill", accountId: "bank" },
  ...{ toAccountId: null, name: "rent", amount: 100, categoryId: "house", goalId: null },
  ...{ rule: { repeats: "month", every: 1, day: 5 }, startsOn: "2026-01-05", endsOn: null },
  ...{ isMainIncome: false, trialEnds: null, status: "active", tracksUse: false },
  ...{ cancelUrl: null, rateBps: null, clientId: null, since: null, until: null },
}
const toFriend = { kind: "move", toAccountId: "friend", categoryId: null } as const
const back: StoredItem = {
  ...{ ...rent, ...row("back"), seriesId: "back", entryKind: "move", label: "move", name: "back" },
  ...{ toAccountId: "friend", categoryId: null, since: 1 },
  ...{ rule: { repeats: "once" }, startsOn: "2026-01-14" },
}
const partBack = entry("part back", { ...toFriend, amount: 10, personSince: 2 })
const settled: StoredSettlement = {
  ...{ ...row("settled"), itemId: "rent", date: "2026-01-05", result: "paid" },
  ...{ transactionId: paidRent.id, pastSettled: false },
}
const checks = [check("bank"), check("card", { ofStatement: true, amount: -100 })]
const checkOfFriend = check("friend", { amount: -100 })

const stored: StoredLists = {
  types: [
    { ...named("spend"), icon: "bank", behaviour: "spend", cash: false },
    { ...named("card type"), icon: "card", behaviour: "card", cash: false },
  ],
  accounts: [
    account("bank", {}),
    account("card", {
      ...{ typeId: "card type", behaviour: "card", statementDay: 20, dueDay: 8 },
      paidFromId: "bank",
    }),
    account("friend", { holder: "person", typeId: null, behaviour: null }),
  ],
  categories: [
    {
      ...named("house"),
      kind: "out",
      parentId: null,
      icon: "home",
      hidden: false,
      budget: null,
      starter: null,
    },
  ],
  checks: [...checks, checkOfFriend],
  statements: [
    {
      ...{ ...row("billed"), accountId: "card", statementDate: "2025-12-20" },
      ...{ dueDate: "2026-01-08", amount: 100, confirmed: false, reopened: false },
      ...{ endsOn: null, paidFromId: null, transactionId: null },
    },
  ],
  cardChecks: [check("card", { id: "before", date: "2025-12-01" }), ...checks.slice(1)],
  cardEntries: [bought, paidCard],
  sums: [
    { ...paidRent, countedFor: "bank" },
    { ...paidCard, countedFor: "bank" },
    { ...paidCard, countedFor: "card" },
  ],
  loanEntries: [],
  entryUses: [],
  usedIds: [],
  items: [rent, back],
  settlements: [settled],
  assumed: [paidRent],
  payments: [partBack],
  uses: [],
  spentToday: [typed],
  goals: [{ ...named("trip"), target: 100, monthly: null, opening: 0, status: "active" }],
  goalSums: [{ ...typed, goalId: "trip" }],
  goalsCorrected: [{ goalId: "trip", amount: 0 }],
  usedGoalIds: ["trip"],
  words: [],
  settings: {
    ...{ ...row("settings"), timeZone: "UTC", payAccountId: "bank", incomeAccountId: "bank" },
    ...{ look: {}, layout: {}, cushion: 0, setUpNext: "bills", trackingSince: today },
    ...{ lockAfter: 5, monthlyBudget: null },
  },
}

const known = { stored, entry: { row: typed, settlement: null }, oldBills: [] }
/** By the place of the month, and what a check knows nothing of. */
const paid = { ...paidRent, place: 5, due: null }
const money = {
  monthFacts: () =>
    Promise.resolve({
      mainIncome: [{ ...rent, id: "salary", entryKind: "in" as const, isMainIncome: true }],
      ...{ trackingSince: checks[0]?.date ?? null, firstEntry: null },
    }),
  month: () =>
    Promise.resolve({
      ...{ sums: [paidRent, typed], accounts: stored.accounts, smaller: [], biggest: [typed] },
    }),
  history: () =>
    Promise.resolve({
      ...{ stored, sums: [paid], checks: stored.checks, loanEntries: [] },
      sinceChecks: [{ ...paidCard, checkId: "check of bank" }],
    }),
  account: () =>
    Promise.resolve({
      ...{ stored, checks: stored.checks, loanEntries: [], entries: 2 },
      sums: [paidRent, paidCard],
      sinceChecks: [{ ...paidCard, checkId: "check of bank" }],
    }),
  category: () =>
    Promise.resolve({ categoryId: "house", sums: [{ ...paid, categoryId: "house", entries: 1 }] }),
  lists: () => Promise.resolve(stored),
  listsAndEntry: (_: DateKey, id: string) =>
    Promise.resolve(id === typed.id ? known : { ...known, entry: null }),
  listsAndDate: (_: DateKey, { itemId }: { itemId: string }) =>
    Promise.resolve(
      itemId === rent.id
        ? { ...known, settlement: settled, paidBy: paidRent }
        : { ...known, settlement: null, paidBy: null },
    ),
  billPaidBy: () => Promise.resolve(null),
  home: () =>
    Promise.resolve({
      stored,
      added: [typed, paidCard],
      spent: [{ date: today, kind: "out" as const, amount: 100 }],
      putOff: [],
    }),
}
const input = (change: Partial<EntryInput>): EntryInput => ({
  ...{ id: typed.id, version: 1, kind: "out", accountId: "bank", toAccountId: null },
  ...{ amount: 100, date: today, note: "rent", categoryId: "house" },
  ...{ beforeCheck: false, toBeforeCheck: false, ...change },
})

interface Commit {
  commit: () => Promise<{ changeId: string | null }>
}

/**
 * Runs Home, the months, one account, one category, and what an entry, a check of a balance and the scheduled job do to bills,
 * once for `runAhead`. Nothing of it is stored. The job finds nothing to do, as what it would make needs a new id.
 */
export async function runMoney(
  commit: Commit = { commit: () => Promise.resolve({ changeId: null }) },
): Promise<void> {
  const ports = { money, commit }
  const bill = { cardId: "card", statementDate: "2025-12-20" } as const
  // The rules for a whole entry. An empty one, as `runAhead` tries on every route, does not get to them.
  moneyContracts.saveEntry.input.safeParse(input({}))
  await makeGetHome(ports)({}, context)
  await makeGetMonth(ports)({}, context)
  await makeGetHistory(ports)({ months: 6 }, context)
  await makeGetAccount(ports)({ id: "bank" }, context)
  await makeGetCategory(ports)({ id: "house" }, context)
  await makeSaveEntry(ports)(input({ ...toCard, paysBill: null }), context)
  await makeSaveEntry(ports)(input({ amount: 110, note: "", notFor: ["rent"] }), context)
  await makePayBill(ports)({ ...bill, entry: input(toCard) }, context)
  await makeSettle(ports)(
    { itemId: "rent", date: "2026-01-05", result: "paid", entry: input({}) },
    context,
  )
  // What is left of what is planned with a friend, and another day for it.
  const { id, version, name, rule, toAccountId, goalId, isMainIncome } = back
  const paidBack = input({ ...toFriend, id: "new", version: 0, amount: 90, note: "", fills: id })
  await makeSaveEntry(ports)(paidBack, context)
  await makeSaveItem(ports)(
    {
      ...{ id, version, entryKind: "move", label: "move", name, rule },
      ...{ accountId: "bank", toAccountId, categoryId: null, goalId, isMainIncome },
      ...{ startsOn: "2026-01-15", trialEnds: null, tracksUse: false, cancelUrl: null },
    },
    context,
  )
  await makeEndItem(ports)({ id: back.id, version: back.version }, context)
  await makeConfirmStatement(ports)(
    { accountId: "card", statementDate: bill.statementDate, amount: 90, nextBill: [] },
    context,
  )
  // The day after both were due, when neither has gone out.
  const soon = "2026-01-09"
  const taken = { change: -100, was: true, happened: false, beforeOther: null }
  await makeCheckBalance(ports)(
    {
      ...{ id: "new", accountId: "bank", date: soon, amount: 0, missedWithdrawal: null },
      // Zero at its last check, less the card and the rent.
      expected: -200,
      rows: [
        { ...taken, key: `card ${bill.statementDate}`, otherId: "card" },
        { ...taken, key: "rent 2026-01-05", otherId: null },
      ],
    },
    { ...context, today: soon },
  )
  await makeAssumeBills(ports)({}, context)
  await makeStatements(ports)({}, context)
}
