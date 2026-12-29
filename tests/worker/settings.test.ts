import { env } from "cloudflare:workers"
import { getTableColumns } from "drizzle-orm"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  makeGetSettings,
  makeSaveSetting,
  type SettingsReader,
} from "../../src/modules/settings/application"
import {
  settingKeys,
  settingsContracts,
  type StoredSettings,
} from "../../src/modules/settings/domain"
import { makeSettingsReader } from "../../src/modules/settings/infrastructure"
import { makeCommitter } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { settings } from "../../src/platform/database/schema/settings"
import { readState } from "../../src/platform/database/state"
import { settingsRoutes } from "../../src/server/routes/settings"
import type { Committer } from "../../src/shared/commit"
import { settingsRow } from "../fixtures/settings"
import { contextOf } from "../helpers/context"
import { memorySettingsReader } from "../memory/settings"
import { memoryStore } from "../memory/store"
import { requestFor, signedIn } from "./requests"

interface Store {
  settings: SettingsReader
  commit: Committer<{ settings: StoredSettings }>
  revision: () => Promise<number>
}
const database = openDatabase(env)
const first = settingsRow()

const inD1 = async (look: Record<string, unknown>): Promise<Store> => {
  await database.update(settings).set({ look })
  return {
    settings: makeSettingsReader(database),
    commit: makeCommitter(database),
    revision: async () => (await readState(database)).revision,
  }
}
const inMemory = (look: Record<string, unknown>): Promise<Store> => {
  const store = memoryStore<{ settings: StoredSettings }>({ settings: [{ ...first, look }] })
  return Promise.resolve({
    settings: memorySettingsReader(store),
    commit: store,
    revision: () => Promise.resolve(store.revision()),
  })
}

describe.each([
  ["D1", inD1],
  ["memory", inMemory],
])("settings in %s", (_, open) => {
  it("are as the spec says at first, and as chosen afterwards", async () => {
    const store = await open({})
    const get = makeGetSettings(store)
    const context = contextOf({ revision: await store.revision() })
    expect(await get({}, context)).toMatchObject({ theme: "auto", sky: "blue" })

    const saved = await makeSaveSetting(store)({ key: "theme", value: "night" }, context)
    expect(saved).toMatchObject({ settings: { theme: "night", sky: "blue" } })
    expect(saved.changeId).not.toBeNull()
    expect(await get({}, context)).toEqual(saved.settings)
    expect(await store.settings.row()).toEqual({
      ...first,
      version: 1,
      updatedAt: context.now,
      look: { theme: "night" },
    })
  })

  it("store nothing when the choice is the one that holds already", async () => {
    const store = await open({ sky: "sea" })
    const context = contextOf({ revision: await store.revision() })
    const save = makeSaveSetting(store)
    expect(await save({ key: "sky", value: "sea" }, context)).toMatchObject({ changeId: null })
    expect(await save({ key: "theme", value: "auto" }, context)).toMatchObject({ changeId: null })
    expect(await store.revision()).toBe(context.revision)
  })

  it("keep both of two choices that are made on two devices", async () => {
    const store = await open({})
    const save = makeSaveSetting(store)
    const context = contextOf({ revision: await store.revision() })
    const both = await Promise.allSettled([
      save({ key: "theme", value: "night" }, context),
      save({ key: "sky", value: "sea" }, context),
    ])
    expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"])
    // The browser sends the refused one again.
    const again = contextOf({ revision: await store.revision() })
    await save({ key: "theme", value: "night" }, again)
    await save({ key: "sky", value: "sea" }, contextOf({ revision: await store.revision() }))
    expect((await store.settings.row()).look).toEqual({ theme: "night", sky: "sea" })
  })
})

it("has a definition for every column that can be chosen", () => {
  // The two accounts are chosen as accounts are made and closed, until Settings offers them.
  const accounts = ["payAccountId", "incomeAccountId"]
  // The steps of the first run write these. Settings offers the cushion later.
  const setUp = ["cushion", "setUpNext", "trackingSince"]
  const row = ["id", "version", "updatedAt", "timeZone", "look", "layout"]
  // Plan is where a budget is set.
  const notChosen = [...row, ...accounts, ...setUp, "monthlyBudget"]
  const columns = Object.keys(getTableColumns(settings))
  expect(columns).toEqual(expect.arrayContaining(notChosen))
  const chosen = columns.filter((name) => !notChosen.includes(name))
  expect(settingKeys).toEqual(expect.arrayContaining(chosen))
  // The other way round: no setting may take the name of a column that is something else.
  expect(settingKeys.filter((key) => notChosen.includes(key))).toEqual([])
})

describe("the routes", () => {
  const send = async (contract: { path: string }, input: unknown) => {
    const route = settingsRoutes.find(({ path }) => path === contract.path)
    if (route === undefined) throw new Error(`no route ${contract.path}`)
    const response = await route.handle(requestFor(route, input), signedIn())
    return { status: response.status, body: await response.json<Record<string, unknown>>() }
  }
  const { get, save, undo } = settingsContracts

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined)
  })

  it("save a choice and take it back", async () => {
    const before = await send(get, {})
    const saved = await send(save, { key: "hidden", value: true })
    expect(saved).toMatchObject({ status: 200, body: { settings: { hidden: true } } })
    expect((await send(get, {})).body).toEqual(saved.body.settings)

    expect(await send(undo, { changeId: saved.body.changeId })).toMatchObject({ status: 200 })
    expect(await send(get, {})).toEqual(before)
  })

  it.each([
    { key: "theme", value: "pink" },
    { key: "sparkles", value: true },
  ])("refuse %o with 422 and store nothing", async (choice) => {
    const before = await database.select().from(settings)
    expect(await send(save, choice)).toMatchObject({ status: 422, body: { code: "invalid" } })
    expect(await database.select().from(settings)).toEqual(before)
  })

  it("read a row that a later or older version of the app has written", async () => {
    await database.update(settings).set({ look: { sparkles: true, theme: 7, sky: "sea" } })
    expect(await send(get, {})).toMatchObject({ status: 200, body: { theme: "auto", sky: "sea" } })
  })
})
