import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type EntrySaved,
  isAboutChoice,
  isToSpend,
  nameKey,
  obstacleText,
  type StoredAccount,
} from "../domain"
import { toLists } from "./listed"
import { paymentsOf, resumePayment } from "./loan-payment"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { seen } from "./rows"

interface Seen {
  id: string
  version: number
}

/** Everything that was made together with an account, what points to something else first. */
const removeAll = (stored: StoredLists, before: StoredAccount): Change<MoneyRows>[] => {
  const { id } = before
  const own = ({ accountId }: { accountId: string }) => accountId === id
  return [
    ...paymentsOf(stored, id).map(
      (row) => ({ op: "delete", table: "items", before: row }) as const,
    ),
    ...stored.statements
      .filter(own)
      .map((row) => ({ op: "delete", table: "cardStatements", before: row }) as const),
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
  }: MoneyPorts): UseCase<
    Seen & { insteadId: string | null },
    { changeId: string | null; deleted: boolean }
  > =>
  async ({ id, version, insteadId }, context) => {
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
        const endsOn = item.endsOn !== null && item.endsOn < today ? item.endsOn : today
        const after = { ...item, status: "ended", endsOn } as const
        changes.push({ op: "update", table: "items", before: item, after })
      }
    } else {
      changes.push(...removeAll(stored, before))
    }
    const about = { label: account.name, undo: true }
    return { ...(await commit.commit(changes, about, context)), deleted: !account.used }
  }

/** What brings a closed account back, and the payment of a loan from its next day on. */
function reopen(stored: StoredLists, before: StoredAccount, today: DateKey): Change<MoneyRows>[] {
  const open = stored.accounts.filter(({ closedAt }) => closedAt === null)
  if (open.some((one) => one.holder === before.holder && one.nameKey === nameKey(before.name))) {
    throw new AppError("rule", "You already have an account with that name. Rename that one first.")
  }

  const [payment, ...earlier] = paymentsOf(stored, before.id)
  const payerId = payment?.accountId ?? before.paidFromId
  const payer = stored.accounts.find(({ id }) => id === payerId)
  if (payer !== undefined && payer.closedAt !== null) {
    throw new AppError("rule", `${payer.name} pays it and is closed. Show that one first.`)
  }
  return [
    { op: "update", table: "accounts", before, after: { ...before, closedAt: null } },
    ...(payment === undefined ? [] : [resumePayment(stored, [payment, ...earlier], today)]),
  ]
}

/** Opens the closed accounts that are no longer at zero, and says which they were. */
export function reopenLeftOver(
  stored: StoredLists,
  balances: EntrySaved["balances"],
  today: DateKey,
): { changes: Change<MoneyRows>[]; reopened: string[] } {
  const closed = stored.accounts.filter(
    ({ id, closedAt }) =>
      closedAt !== null &&
      balances.some(({ accountId, balance }) => accountId === id && balance !== 0),
  )
  return {
    changes: closed.flatMap((row) => reopen(stored, row, today)),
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
    return commit.commit(changes, { label: before.name, undo: true }, context)
  }
