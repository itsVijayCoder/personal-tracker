import {
  makeCloseAccount,
  makeGetLists,
  makeRemoveCategory,
  makeRemoveType,
  makeReopenAccount,
  makeReorder,
  makeSaveAccount,
  makeSaveCategory,
  makeSaveType,
  makeShowCategory,
  type MoneyReader,
} from "../../src/modules/money/application"
import type { ListedAccount } from "../../src/modules/money/domain"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { type ChangeReader, makeUndoChange } from "../../src/modules/settings/application"
import { makeChangeReader } from "../../src/modules/settings/infrastructure"
import { makeUndoCommitter } from "../../src/platform/database/commit"
import type { AnyRows, Committer } from "../../src/shared/commit"
import type { UseCase } from "../../src/shared/use-case"
import { contextOf } from "../helpers/context"
import { memoryMoneyReader } from "../memory/money"
import { memoryChangeReader } from "../memory/settings"
import { database, openD1, openMemory, type World } from "./worlds"

/* The use cases of money, once on the real database and once on tables in memory. */

type Start = Parameters<typeof openD1>[0]

interface Ports extends World {
  money: MoneyReader
  changes: ChangeReader
  undoCommit: Committer<AnyRows>
}

/** Everything that a screen can do. Each call reads the revision anew, as a request does. */
function appOn(ports: Ports) {
  /** The day on which it happens. A test turns it on. */
  const clock = { today: contextOf().today }
  const asked =
    <I, O>(useCase: UseCase<I, O>) =>
    async (input: I) =>
      useCase(input, contextOf({ ...clock, revision: await ports.revision() }))
  const lists = () => asked(makeGetLists(ports))({})
  return {
    ...ports,
    clock,
    lists,
    account: async (name: string): Promise<ListedAccount> => {
      const found = (await lists()).accounts.find((one) => one.name === name)
      if (found === undefined) throw new Error(`no account ${name}`)
      return found
    },
    saveAccount: asked(makeSaveAccount(ports)),
    closeAccount: asked(makeCloseAccount(ports)),
    reopenAccount: asked(makeReopenAccount(ports)),
    reorder: asked(makeReorder(ports)),
    saveType: asked(makeSaveType(ports)),
    removeType: asked(makeRemoveType(ports)),
    saveCategory: asked(makeSaveCategory(ports)),
    removeCategory: asked(makeRemoveCategory(ports)),
    showCategory: asked(makeShowCategory(ports)),
    undo: async ({ changeId }: { changeId: string | null }) =>
      asked(makeUndoChange({ changes: ports.changes, commit: ports.undoCommit }))({
        changeId: changeId ?? "",
      }),
  }
}
export type MoneyApp = ReturnType<typeof appOn>

const inD1 = async (start: Start): Promise<MoneyApp> =>
  appOn({
    ...(await openD1(start)),
    money: makeMoneyReader(database),
    changes: makeChangeReader(database),
    undoCommit: makeUndoCommitter(database),
  })

const inMemory = (start: Start): Promise<MoneyApp> => {
  const world = openMemory(start)
  return Promise.resolve(
    appOn({
      ...world,
      money: memoryMoneyReader(world.memory),
      changes: memoryChangeReader(world.memory),
      undoCommit: world.memory,
    }),
  )
}

/** What was said instead of storing something. */
export const refusal = (running: Promise<unknown>): Promise<string> =>
  running.then(
    () => "stored",
    (error: unknown) => (error instanceof Error ? error.message : "something else"),
  )

export const moneyWorlds = [
  ["D1", inD1],
  ["memory", inMemory],
] as const
