import type { Page } from "@playwright/test"
import type * as z from "zod"
import {
  type AccountDetails,
  type AccountInput,
  type MoneyLists,
  moneyContracts,
  startLists,
} from "../../src/modules/money/domain"
import type { Contract } from "../../src/shared/contract"
import { newId } from "../../src/shared/id"
import { insertRows } from "./database"

/** The name of a column: `nameKey` is `name_key`. */
const column = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
const inColumns = (row: object) =>
  Object.fromEntries(
    Object.entries({ ...row, version: 1 }).map(([name, value]: [string, unknown]) => [
      column(name),
      typeof value === "boolean" ? Number(value) : (value as string | number | null),
    ]),
  )

/** Gives Ravi what set-up gives every owner, as he comes to these tests without a set-up. */
export function insertStartLists(state: string) {
  const lists = startLists()
  insertRows(state, {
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

/** A bill of the past, so that its account and its category count as used. */
export function insertPastBill(
  state: string,
  { accountId, categoryId = null }: { accountId: string; categoryId?: string | null },
): void {
  const id = newId()
  insertRows(state, {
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
  lists: ReturnType<typeof insertStartLists>,
  about: { name: string; type: string; colour: AccountInput["colour"]; opening: number },
  details: AccountDetails = {},
): Promise<string> {
  const { type, ...given } = about
  const known = lists.types.find(({ name }) => name === type)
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
