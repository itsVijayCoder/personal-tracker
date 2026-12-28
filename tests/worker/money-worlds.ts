import { makeDecisionReader } from "../../src/modules/decisions/infrastructure"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { makeChangeReader } from "../../src/modules/settings/infrastructure"
import { makeUndoCommitter } from "../../src/platform/database/commit"
import { appOn, type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { database, openD1 } from "./worlds"

/* The use cases of money, once on the real database and once on tables in memory. */

export const inD1 = async (start: Start): Promise<MoneyApp> =>
  appOn({
    ...(await openD1(start)),
    money: makeMoneyReader(database),
    changes: makeChangeReader(database),
    decisions: makeDecisionReader(database),
    undoCommit: makeUndoCommitter(database),
  })

/** What was said instead of storing something. */
export const refusal = (running: Promise<unknown>): Promise<string> =>
  running.then(
    () => "stored",
    (error: unknown) => (error instanceof Error ? error.message : "something else"),
  )

export const moneyWorlds = [
  ["D1", inD1],
  ["memory", openMoney],
] as const
