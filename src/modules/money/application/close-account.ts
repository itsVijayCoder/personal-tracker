import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type EntrySaved,
  type FromGoal,
  isAboutChoice,
  isToSpend,
  nameKey,
  obstacleText,
  type StoredAccount,
  type StoredStatement,
} from "../domain"
import { settlementSteps, storedAfter } from "./after"
import { refuseOnClosedOf } from "./closed"
import { askGoalsOf } from "./goals"
import { toLists } from "./listed"
import { endPayment, goOn, paymentsOf, resumePayment } from "./loan-payment"
import { endPlan, plansOnClosed } from "./plans"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { seen } from "./rows"

interface Seen {
  id: string
  version: number
}

/**
 * Everything that was made together with an account, what points to something else first. A bill of
 * another card forgets that this one was to pay it, as it had nothing to pay.
 */
const removeAll = (
  stored: StoredLists,
  before: StoredAccount,
  statements: readonly StoredStatement[],
): Change<MoneyRows>[] => {
  const { id } = before
  const own = ({ accountId }: { accountId: string }) => accountId === id
  return [
    ...paymentsOf(stored, id).map(
      (row) => ({ op: "delete", table: "items", before: row }) as const,
    ),
    ...statements.map((row): Change<MoneyRows> => {
      const about = { table: "cardStatements", before: row } as const
      return own(row)
        ? { op: "delete", ...about }
        : { op: "update", ...about, after: { ...row, paidFromId: null } }
    }),
    ...stored.checks
      .filter(own)
      .map((row) => ({ op: "delete", table: "balanceChecks", before: row }) as const),
    { op: "delete", table: "accounts", before },
  ]
}

/**
 * Closes an account, or deletes one that was never used. If it was the usual one, or the one that
 * income goes to, `insteadId` takes over.
 */
export const makeCloseAccount =
  ({
    money,
    commit,
  }: Pick<MoneyPorts, "commit"> & {
    money: Pick<MoneyReader, "lists" | "statementsAbout">
  }): UseCase<
    Seen & { insteadId: string | null; fromGoals?: readonly FromGoal[] | undefined },
    { changeId: string | null; deleted: boolean }
  > =>
  async ({ id, version, insteadId, fromGoals: from }, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    const before = seen(stored.accounts, { id, version })
    const { accounts } = toLists(stored, today)
    const account = accounts.find((one) => one.id === id)
    if (account === undefined) throw new AppError("not_found", "This is not an account of yours.")
    if (account.closed) return { changeId: null, deleted: false }

    const instead = accounts.find((one) => one.id === insteadId)
    const isGood =
      instead !== undefined && !instead.closed && isToSpend(instead) && instead !== account
    if (insteadId !== null && !isGood) {
      throw new AppError("rule", "Choose another account that you can spend from.")
    }
    const left = account.stops.find((obstacle) => !isGood || !isAboutChoice(obstacle))
    // The figure may be hidden on the screen that shows this.
    if (left !== undefined)
      throw new AppError(
        "rule",
        obstacleText(left, () => "an amount"),
      )

    const { settings } = stored
    const { payAccountId, incomeAccountId } = settings
    const changes: Change<MoneyRows>[] =
      payAccountId === id || incomeAccountId === id
        ? [
            {
              op: "update",
              table: "settings",
              before: settings,
              after: {
                ...settings,
                payAccountId: payAccountId === id ? insteadId : payAccountId,
                incomeAccountId: incomeAccountId === id ? insteadId : incomeAccountId,
              },
            },
          ]
        : []
    if (account.used) {
      changes.push({ op: "update", table: "accounts", before, after: { ...before, closedAt: now } })
      for (const item of paymentsOf(stored, id).filter(({ status }) => status === "active")) {
        changes.push(endPayment(stored, item, today))
      }
      const then = storedAfter(stored, changes, today)
      changes.push(...plansOnClosed(then).map((row) => endPlan(row, context)))
    } else {
      changes.push(...removeAll(stored, before, await money.statementsAbout(id)))
    }
    // One that is deleted takes with it what it was added with.
    const kept = askGoalsOf(stored, changes, { today, from })
    const about = { label: account.name, undo: true }
    const { changeId } = await commit.commit([...changes, ...kept.changes], about, context)
    return { changeId, deleted: !account.used }
  }

interface Together {
  /** The closed accounts that come back in the same moment. */
  back: readonly StoredAccount[]
  /** The payments of which a date is open again. */
  opened: ReadonlySet<string>
}

/** What brings a closed account back, and the payment of a loan from its next day on. */
function reopen(
  stored: StoredLists,
  before: StoredAccount,
  today: DateKey,
  { back, opened }: Together = { back: [], opened: new Set() },
): Change<MoneyRows>[] {
  const isOpen = (one: StoredAccount) => one.closedAt === null || back.includes(one)
  const open = stored.accounts.filter((one) => one !== before && isOpen(one))
  if (open.some((one) => one.holder === before.holder && one.nameKey === nameKey(before.name))) {
    throw new AppError("rule", "You already have an account with that name. Rename that one first.")
  }

  const [payment, ...earlier] = paymentsOf(stored, before.id)
  return [
    { op: "update", table: "accounts", before, after: { ...before, closedAt: null } },
    ...(payment === undefined
      ? []
      : resumePayment(stored, [payment, ...earlier], { today, opened })),
  ]
}

/** The payments of which a change takes back that a date is settled. */
const openedBy = (changes: readonly Change<MoneyRows>[]): ReadonlySet<string> =>
  new Set(
    settlementSteps(changes).flatMap(({ before, after }) =>
      before !== null && (after === null || after.result === "reopened") ? [before.itemId] : [],
    ),
  )

/**
 * Opens the closed accounts that are no longer at zero once some changes are stored, and says which
 * they were. A loan that is open takes up the payment of which a date is open again. If its last one
 * was stopped, it goes on like that of a closed loan, as what it was stopped for has not happened:
 * also when any other correction has the loan owe more. What the loan gives anew starts nothing.
 */
export function reopenLeftOver(
  stored: StoredLists,
  {
    changes,
    balances,
    owesMore = () => false,
  }: {
    changes: readonly Change<MoneyRows>[]
    balances: EntrySaved["balances"]
    /** Whether a loan owes more than before, as something was not what it seemed to be. */
    owesMore?: (loanId: string) => boolean
  },
  today: DateKey,
): { changes: Change<MoneyRows>[]; reopened: string[] } {
  const opened = openedBy(changes)
  const [closed, others] = [
    stored.accounts.filter(
      ({ id, closedAt }) =>
        closedAt !== null &&
        balances.some(({ accountId, balance }) => accountId === id && balance !== 0),
    ),
    stored.accounts.filter(({ closedAt }) => closedAt === null),
  ]
  const back = others.flatMap(({ id }) => {
    const [last, ...earlier] = paymentsOf(stored, id)
    if (last === undefined) return []
    const waiting = [last, ...earlier].filter((one) => one.status === "ended" && opened.has(one.id))
    return last.status === "ended" && (waiting.length > 0 || owesMore(id))
      ? resumePayment(stored, [last, ...earlier], { today, opened })
      : waiting.map(goOn)
  })
  return {
    changes: [
      ...closed.flatMap((row) => reopen(stored, row, today, { back: closed, opened })),
      ...back,
    ],
    reopened: closed.map(({ name }) => name),
  }
}

/** Brings a closed account back because somebody asked for it. */
export const makeReopenAccount =
  ({ money, commit }: MoneyPorts): UseCase<Seen, { changeId: string | null }> =>
  async (given, context) => {
    const stored = await money.lists(context.today)
    const before = seen(stored.accounts, given)
    if (before.closedAt === null) return { changeId: null }
    const changes = reopen(stored, before, context.today)
    refuseOnClosedOf(stored, changes, context.today)
    return commit.commit(changes, { label: before.name, undo: true }, context)
  }
