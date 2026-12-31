import * as z from "zod"
import { id } from "@/shared/id"
import type { Paise } from "@/shared/money"
import { type AccountField, type Behaviour, behaviourOf } from "./behaviours"
import { isToSpend, lastSpendable } from "./closing"
import { accountColours } from "./colours"
import { asksGoals } from "./goal-input"
import { amountInput, zeroOrMore } from "./limits"
import type { ListedAccount, MoneyLists } from "./lists"
import { nameInput, nameKey } from "./name"
import { behaviourInput } from "./type-input"

const everyMonth = "Use days from 1 to 28, so every month has them."
const day = z.int(everyMonth).min(1, everyMonth).max(28, everyMonth)
const payer = "Choose the account that pays it."
const rate = "Use a rate from 0 to 100."

/** What each field takes. Which of them an account has is said by its behaviour. */
const fields = {
  counts: z.boolean(),
  statementDay: day,
  dueDay: day,
  /** Of what is owed, how much is on the bill that is out already. Only a new card is asked. */
  billed: zeroOrMore,
  limit: amountInput("Enter the limit, or leave it empty.").nullable(),
  /** In hundredths of a percent. Null when it is not known. */
  rateBps: z.int(rate).min(0, rate).max(100_00, rate).nullable(),
  payment: amountInput("Enter what you pay each month."),
  paymentDay: day,
  paidFromId: z.uuid(payer),
} satisfies Record<AccountField, z.ZodType>

const optional = <T extends z.ZodType>(schema: T) => schema.optional()

/** Any field may be missing here. `accountProblems` knows the behaviour, and so what must be there. */
const details = z.strictObject({
  counts: optional(fields.counts),
  statementDay: optional(fields.statementDay),
  dueDay: optional(fields.dueDay),
  billed: optional(fields.billed),
  limit: optional(fields.limit),
  rateBps: optional(fields.rateBps),
  payment: optional(fields.payment),
  paymentDay: optional(fields.paymentDay),
  paidFromId: optional(fields.paidFromId),
})
export type AccountDetails = z.infer<typeof details>

/** A new account has version 0, and names its own id. */
export const accountInput = z.strictObject({
  id,
  version: z.int().min(0),
  name: nameInput,
  typeId: id,
  /** What the type does, as the form knew it. It says what the fields and the amounts mean. */
  behaviour: behaviourInput,
  colour: z.enum(accountColours),
  /** What a new one holds, or what is owed on it. Always above zero, its behaviour gives the sign. */
  opening: zeroOrMore.nullable(),
  details,
})
export type AccountInput = z.infer<typeof accountInput>

/** The same as it is sent: another type can take away what goals hold. */
export const saveAccountInput = accountInput.extend(asksGoals)
export type SaveAccountInput = z.infer<typeof saveAccountInput>

export type AccountFormField = AccountField | "name" | "typeId" | "opening"
type Problems<Field extends string> = Partial<Record<Field, string>>

/** The amounts were typed for something else, so a person has to look at them again. */
const worksOtherwise = "This type works in another way now. Choose it again."

/** Fields that are left out when nobody knows. */
const mayBeMissing: readonly AccountField[] = ["counts", "billed", "limit", "rateBps"]

/** The fields that a form asks for. What is on the first bill is only asked once. */
export const fieldsOf = (behaviour: Behaviour, isNew: boolean): readonly AccountField[] =>
  behaviour.fields.filter((field) => isNew || field !== "billed")

/** Whether an account can pay a card or a loan. */
export const canPay = (account: ListedAccount): boolean =>
  !account.closed && !behaviourOf(account.behaviour).owes

/**
 * Whether money goes from one loan to another. That is recorded on the day it moves and never
 * planned, so on the days ahead each loan is followed for itself.
 */
export function isBetweenLoans(
  { accountId, toAccountId }: { accountId: string | null; toAccountId: string | null },
  accounts: readonly Pick<ListedAccount, "id" | "behaviour">[],
): boolean {
  const isLoan = (id: string | null) =>
    accounts.some((one) => one.id === id && behaviourOf(one.behaviour).addsInterest)
  return isLoan(accountId) && isLoan(toAccountId)
}

const isNameTaken = (
  others: readonly { id: string; name: string }[],
  { id: own, name }: { id: string; name: string },
): boolean => others.some((one) => one.id !== own && nameKey(one.name) === nameKey(name))

/** Those that a new one of this name would be mistaken for: closed accounts and hidden categories. */
export const namesakeIn = <One extends { id: string; name: string }>(
  putAway: readonly One[],
  name: string,
): One | null => putAway.find((one) => nameKey(one.name) === nameKey(name)) ?? null

/**
 * What is wrong with an account as it was filled in, by field. The form asks before it sends
 * anything, and the server asks again.
 */
export function accountProblems(
  input: AccountInput,
  { accounts, types }: Pick<MoneyLists, "accounts" | "types">,
): Problems<AccountFormField> {
  const problems: Problems<AccountFormField> = {}
  const open = accounts.filter(({ closed }) => !closed)
  const others = open.filter((one) => one.id !== input.id)
  if (isNameTaken(others, input)) problems.name = "You already have an account with that name."

  const type = types.find((one) => one.id === input.typeId)
  if (type === undefined) return { ...problems, typeId: "Choose a type." }
  if (type.behaviour !== input.behaviour) return { ...problems, typeId: worksOtherwise }
  const behaviour = behaviourOf(type.behaviour)
  const before = accounts.find((one) => one.id === input.id)
  const isNew = before === undefined

  if (before !== undefined && !behaviourOf(before.behaviour).canBecome(behaviour.id)) {
    problems.typeId =
      "A card or a loan stays one, because every past payment would change its meaning."
  } else if (before !== undefined && !before.closed && isToSpend(before) && !behaviour.mayCount) {
    if (!others.some(isToSpend)) problems.typeId = lastSpendable
  }

  if (isNew && input.opening === null) problems.opening = "Enter an amount, or 0."
  for (const field of fieldsOf(behaviour, isNew)) {
    const value = input.details[field]
    if (value === undefined && mayBeMissing.includes(field)) continue
    const checked = fields[field].safeParse(value)
    if (!checked.success) problems[field] = checked.error.issues[0]?.message ?? "This is not right."
  }

  const { paidFromId, billed = 0 } = input.details
  if (behaviour.fields.includes("paidFromId") && problems.paidFromId === undefined) {
    if (!others.some((one) => one.id === paidFromId && canPay(one))) problems.paidFromId = payer
  }
  if (behaviour.fields.includes("billed") && billed > (input.opening ?? billed)) {
    problems.billed = "The bill cannot be more than you owe."
  }
  return problems
}

/** What an account opens with, below zero for what is owed. */
export const signedOpening = (behaviour: Behaviour, opening: Paise): Paise =>
  behaviour.opening === "owe" ? 0 - opening : opening
