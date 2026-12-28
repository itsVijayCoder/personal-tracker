import { newId } from "@/shared/id"
import { type Paise, readAmount } from "@/shared/money"
import {
  type AccountColour,
  accountColours,
  type AccountFormField,
  type AccountInput,
  accountInput,
  accountProblems,
  type Behaviour,
  type BehaviourId,
  behaviourOf,
  behaviours,
  canPay,
  fieldsOf,
  type ListedAccount,
  type ListedType,
  type MoneyLists,
} from "../domain"

/**
 * An account as it is being filled in, with a place for what any type asks. So nothing is lost when
 * the type changes. An amount is undefined while it is still as it is stored.
 */
export interface AccountDraft {
  id: string
  version: number
  name: string
  typeId: string
  /** What the type did when it was chosen. What is typed was typed for that. */
  worksAs: BehaviourId
  colour: AccountColour
  counts: boolean
  opening: string
  statementDay: string
  dueDay: string
  billed: string
  limit: string | undefined
  rate: string
  payment: string | undefined
  paymentDay: string
  paidFromId: string | null
}

const text = (value: number | null | undefined) => (value == null ? "" : String(value))

/**
 * The form as it opens, for an account that is there or for a new one. A new one can start with its
 * type, and is then called after it while that says enough: a bank or cash, and no card.
 */
export function startDraft(
  account: ListedAccount | null,
  lists: MoneyLists,
  startType?: ListedType,
): AccountDraft {
  const { accounts, types, payAccountId } = lists
  const usual = accounts.find(({ id }) => id === payAccountId)
  const first = startType ?? types[0]
  const startName =
    startType !== undefined && behaviourOf(startType.behaviour).mayCount ? startType.name : ""
  const { card, loan, payment } = account ?? { card: null, loan: null, payment: null }
  return {
    id: account?.id ?? newId(),
    version: account?.version ?? 0,
    name: account?.name ?? startName,
    typeId: account?.typeId ?? first?.id ?? "",
    worksAs: account?.behaviour ?? first?.behaviour ?? behaviours[0].id,
    colour: account?.colour ?? accountColours[accounts.length % accountColours.length] ?? "ink",
    counts: account?.counts ?? true,
    opening: "",
    statementDay: text(card?.statementDay),
    dueDay: text(card?.dueDay),
    billed: "",
    limit: undefined,
    rate: loan?.rateBps == null ? "" : text(loan.rateBps / 100),
    payment: undefined,
    paymentDay: text(loan?.paymentDay),
    paidFromId:
      account === null
        ? usual !== undefined && canPay(usual)
          ? usual.id
          : null
        : (card?.paidFromId ?? payment?.paidFromId ?? null),
  }
}

/** Null for nothing. What cannot be read is no number, and so is refused with the rule of its field. */
const amountIn = (typed: string): Paise | null =>
  typed.trim() === "" ? null : (readAmount(typed) ?? Number.NaN)
const dayIn = (typed: string): number | undefined =>
  typed.trim() === "" ? undefined : /^\s*\d{1,2}\s*$/.test(typed) ? Number(typed) : Number.NaN

export type Problems = Partial<Record<AccountFormField, string>>

interface Checked {
  /** Null while the type has to be chosen, or chosen again. */
  behaviour: Behaviour | null
  problems: Problems
  /** What can be sent, once nothing is wrong. */
  input: AccountInput | null
}

/** What the form would send, or what is wrong with it by field. */
export function checkDraft(
  draft: AccountDraft,
  account: ListedAccount | null,
  lists: MoneyLists,
): Checked {
  const type = lists.types.find(({ id }) => id === draft.typeId)
  const behaviour = type?.behaviour === draft.worksAs ? behaviourOf(type.behaviour) : null
  const { id, version, name, typeId, worksAs, colour, limit, payment } = draft
  const all: AccountInput["details"] = {
    counts: draft.counts,
    statementDay: dayIn(draft.statementDay),
    dueDay: dayIn(draft.dueDay),
    billed: amountIn(draft.billed) ?? undefined,
    limit: limit === undefined ? (account?.limit ?? null) : amountIn(limit),
    // Two places after the point, as with rupees and paise.
    rateBps: amountIn(draft.rate),
    payment: payment === undefined ? account?.payment?.amount : (amountIn(payment) ?? undefined),
    paymentDay: dayIn(draft.paymentDay),
    paidFromId: draft.paidFromId ?? undefined,
  }
  const asked = behaviour === null ? [] : fieldsOf(behaviour, account === null)
  const input: AccountInput = {
    id,
    version,
    name,
    typeId,
    behaviour: worksAs,
    colour,
    opening: account === null ? amountIn(draft.opening) : null,
    details: Object.fromEntries(asked.map((field) => [field, all[field]])),
  }

  const problems: Problems = accountProblems(input, lists)
  const read = accountInput.safeParse(input)
  for (const { path, message } of read.error?.issues ?? []) {
    const field = (path[0] === "details" ? path[1] : path[0]) as AccountFormField
    problems[field] ??= message
  }
  const isRight = Object.keys(problems).length === 0
  return { behaviour, problems, input: isRight && read.success ? read.data : null }
}
