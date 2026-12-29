import type { Page } from "@playwright/test"
import type * as z from "zod"
import {
  type AccountDetails,
  type AccountInput,
  type AccountType,
  type MoneyLists,
  type StoredEntry,
  moneyContracts,
  startLists,
} from "../../src/modules/money/domain"
import { type ItemInput, timelineContracts } from "../../src/modules/timeline/domain"
import type { Contract } from "../../src/shared/contract"
import { newId } from "../../src/shared/id"
import type { Start } from "../memory/world"
import { insertRows } from "./database"

/** The name of a column: `nameKey` is `name_key`. */
const column = (name: string) =>
  name === "limit" ? "credit_limit" : name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
const inColumns = (row: object) =>
  Object.fromEntries(
    Object.entries({ ...row, version: 1 }).map(([name, value]: [string, unknown]) => [
      column(name),
      typeof value === "boolean"
        ? Number(value)
        : typeof value === "object" && value !== null
          ? JSON.stringify(value)
          : (value as string | number | null),
    ]),
  )

type StartLists = ReturnType<typeof startLists>

/** Gives Ravi what set-up gives every owner, as he comes to these tests without a set-up. */
export async function insertStartLists(state: string) {
  const lists = startLists()
  await insertRows(state, {
    account_types: lists.types.map(inColumns),
    categories: lists.categories.map(inColumns),
  })
  return lists
}

/** The lists as the page gets them. */
export const readLists = (page: Page): Promise<MoneyLists> =>
  page.evaluate(
    async (address) => (await (await fetch(address)).json()) as MoneyLists,
    moneyContracts.lists.path,
  )

/** Rows as the fixtures make them, for what only time brings about. */
export async function insertMoney(state: string, start: Start): Promise<void> {
  const {
    accountTypes = [],
    categories = [],
    accounts = [],
    balanceChecks = [],
    items = [],
    transactions = [],
    goals = [],
    usage = [],
  } = start
  await insertRows(state, {
    account_types: accountTypes.map(inColumns),
    categories: categories.map(inColumns),
    accounts: accounts.map(inColumns),
    balance_checks: balanceChecks.map(inColumns),
    items: items.map(inColumns),
    transactions: transactions.map(inColumns),
    goals: goals.map(inColumns),
    usage: usage.map(inColumns),
  })
}

/** Entries as they would be after a while, too many to type. */
export async function insertEntries(state: string, entries: readonly StoredEntry[]): Promise<void> {
  await insertRows(state, { transactions: entries.map(inColumns) })
}

/** A bill of the past, so that its account and its category count as used. */
export async function insertPastBill(
  state: string,
  { accountId, categoryId = null }: { accountId: string; categoryId?: string | null },
): Promise<void> {
  const id = newId()
  await insertRows(state, {
    items: {
      id,
      version: 1,
      series_id: id,
      entry_kind: "out",
      label: "bill",
      account_id: accountId,
      name: "Old bill",
      amount: 100_00,
      category_id: categoryId,
      rule: JSON.stringify({ repeats: "month", every: 1, day: 5 }),
      starts_on: "2026-06-05",
      ends_on: "2026-07-05",
      is_main_income: 0,
      tracks_use: 0,
      status: "ended",
    },
  })
}

/** Sends something as the page would, for what a test needs before it starts. */
const send = <I extends z.ZodType>(
  page: Page,
  { path }: Contract<I, unknown>,
  input: z.input<I>,
): Promise<void> =>
  page.evaluate(
    async ([address, body]) => {
      const headers = { "content-type": "application/json" }
      const response = await fetch(address, { method: "POST", headers, body })
      if (!response.ok) throw new Error(await response.text())
    },
    [path, JSON.stringify(input)] as const,
  )

/** Adds an account the short way. */
export async function addAccount(
  page: Page,
  { types }: { types: readonly Pick<AccountType, "id" | "name" | "behaviour">[] },
  about: { name: string; type: string; colour: AccountInput["colour"]; opening: number },
  details: AccountDetails = {},
): Promise<string> {
  const { type, ...given } = about
  const known = types.find(({ name }) => name === type)
  if (known === undefined) throw new Error(`no type ${type}`)
  const { id: typeId, behaviour } = known
  const id = newId()
  await send(page, moneyContracts.saveAccount, {
    ...given,
    id,
    version: 0,
    typeId,
    behaviour,
    details,
  })
  return id
}

/** Adds something that repeats or lies ahead. */
export const addItem = (page: Page, input: Omit<ItemInput, "id" | "version">): Promise<void> =>
  send(page, timelineContracts.saveItem, { ...input, id: newId(), version: 0 })

/** Accounts of every sort, as in the prototype. */
export async function addAccounts(page: Page, lists: StartLists) {
  await page.goto("/settings")
  const add = (
    name: string,
    type: string,
    colour: Parameters<typeof addAccount>[2]["colour"],
    rupees: number,
    details: Parameters<typeof addAccount>[3] = {},
  ) => addAccount(page, lists, { name, type, colour, opening: rupees * 100 }, details)
  const paidFromId = await add("Main bank", "Bank account", "blue", 31_221, { counts: true })
  await add("Second bank", "Bank account", "teal", 8_500, { counts: false })
  const card = { statementDay: 26, dueDay: 15, paidFromId }
  await add("Everyday card", "Credit card", "ink", 1_801, { ...card, limit: 1_00_000_00 })
  await add("Online card", "Credit card", "violet", 1_160, { ...card, limit: null })
  await add("Cash", "Cash", "steel", 1_340, { counts: true })
  await add("Travel wallet", "Wallet", "clay", 300, { counts: true })
  await add("Savings", "Savings", "indigo", 44_500)
  await add("Personal loan", "Loan", "plum", 2_10_000, {
    paidFromId,
    payment: 9_800_00,
    paymentDay: 5,
    rateBps: 1250,
  })
}
