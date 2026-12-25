import type { AccessStore } from "../../src/modules/access/application"
import { makeAccessStore } from "../../src/modules/access/infrastructure"
import { memoryAccessStore } from "../memory/access"
import { database, openD1, openMemory, type World } from "./worlds"

/* The tables of access, once in the real database and once in memory, for tests of both. */

type Start = Parameters<typeof openD1>[0]

export interface AccessWorld extends World {
  store: AccessStore
}

export const inD1 = async (start: Start): Promise<AccessWorld> => ({
  ...(await openD1(start)),
  store: makeAccessStore(database),
})

export const inMemory = (start: Start): Promise<AccessWorld> => {
  const world = openMemory(start)
  return Promise.resolve({ ...world, store: memoryAccessStore(world.memory) })
}
