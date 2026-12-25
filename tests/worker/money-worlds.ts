import type { MoneyReader } from "../../src/modules/money/application"
import { makeMoneyReader } from "../../src/modules/money/infrastructure"
import { memoryMoneyReader } from "../memory/money"
import { database, openD1, openMemory, type World } from "./worlds"

/* The tables of money, once in the real database and once in memory, for tests of both. */

type Start = Parameters<typeof openD1>[0]

interface MoneyWorld extends World {
  money: MoneyReader
}

const inD1 = async (start: Start): Promise<MoneyWorld> => ({
  ...(await openD1(start)),
  money: makeMoneyReader(database),
})

const inMemory = (start: Start): Promise<MoneyWorld> => {
  const world = openMemory(start)
  return Promise.resolve({ ...world, money: memoryMoneyReader(world.memory) })
}

export const moneyWorlds = [
  ["D1", inD1],
  ["memory", inMemory],
] as const
