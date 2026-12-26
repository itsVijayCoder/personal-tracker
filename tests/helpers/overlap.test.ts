import { mkdirSync, mkdtempSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { insertRows } from "./database"
import { makeFront } from "./front"

/*
 * SQLite refuses a second writer at once, and the app then answers 500. Here an app is held in the
 * middle of a request, while a test wants to write.
 */

let front: Server
let app: Server
let address: string
let database: DatabaseSync
let state: string
/** The requests that the app has, each to be answered when the test says so. */
let working: (() => void)[]
/** What the app found in the table each time when it was about to answer. */
let seen: unknown[]
let answers: string

const listen = (server: Server) =>
  new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port)
    })
  })
const connections = () =>
  new Promise<number>((resolve) => {
    front.getConnections((_, open) => {
      resolve(open)
    })
  })
const rows = () => database.prepare("SELECT count(*) AS n FROM accounts").get()?.n
const addAccount = async () => {
  await insertRows(state, { accounts: { id: "a" } })
}

beforeEach(async () => {
  state = mkdtempSync(join(tmpdir(), "state-"))
  const folder = join(state, "v3/d1/made-up")
  mkdirSync(folder, { recursive: true })
  database = new DatabaseSync(join(folder, "made-up.sqlite"))
  database.exec("CREATE TABLE accounts (id TEXT)")
  working = []
  seen = []
  answers = "done"
  app = createServer((_, answer) => {
    working.push(() => {
      seen.push(rows())
      answer.end(answers)
    })
  })
  front = makeFront(await listen(app))
  address = `http://127.0.0.1:${String(await listen(front))}`
  vi.stubEnv("E2E_FRONT", address)
})
afterEach(() => {
  vi.unstubAllEnvs()
  for (const server of [front, app]) {
    server.close()
    server.closeAllConnections()
  }
  database.close()
})

it("writes only when the app has finished what a page asked", async () => {
  const asked = fetch(address)
  await expect.poll(() => working).toHaveLength(1)
  const written = addAccount()
  working[0]?.()
  expect(await (await asked).text()).toBe("done")
  await written
  expect(seen).toEqual([0])
  expect(rows()).toBe(1)
})

it("waits for the app also when the page has gone", async () => {
  const leave = new AbortController()
  const asked = fetch(address, { signal: leave.signal })
  await expect.poll(() => working).toHaveLength(1)
  leave.abort()
  await expect(asked).rejects.toThrow()
  const written = addAccount()
  working[0]?.()
  await written
  expect(seen).toEqual([0])
})

it("keeps what a page asks meanwhile until the rows are there", async () => {
  const first = fetch(address)
  await expect.poll(() => working).toHaveLength(1)
  const written = addAccount()
  // The front has heard that it is to hold, as it answers one after the other on this computer.
  await expect.poll(connections).toBe(2)
  const second = fetch(address)
  working[0]?.()
  await first
  await written
  await expect.poll(() => working).toHaveLength(2)
  working[1]?.()
  await second
  expect(seen).toEqual([0, 1])
})

it("does not wait for ever for a long answer that nobody reads any more", async () => {
  answers = "a".repeat(1_000_000)
  const leave = new AbortController()
  const asked = fetch(address, { signal: leave.signal })
  await expect.poll(() => working).toHaveLength(1)
  leave.abort()
  await expect(asked).rejects.toThrow()
  await expect.poll(connections).toBe(0)
  working[0]?.()
  await addAccount()
  expect(rows()).toBe(1)
})

it("forgets what a page asked and left while it had to wait", async () => {
  const leave = new AbortController()
  const first = fetch(address)
  await expect.poll(() => working).toHaveLength(1)
  const written = addAccount()
  await expect.poll(connections).toBe(2)
  const second = fetch(address, { signal: leave.signal })
  await expect.poll(connections).toBe(3)
  leave.abort()
  await expect(second).rejects.toThrow()
  await expect.poll(connections).toBe(2)
  working[0]?.()
  await first
  await written
  await addAccount()
  expect(working).toHaveLength(1)
  expect(rows()).toBe(2)
})
