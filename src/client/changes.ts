import type { QueryClient, QueryKey } from "@tanstack/react-query"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { ApiError, mayBeStored, mayWorkLater } from "./api"
import { queryKeys } from "./query-keys"
import { forgetGoals } from "./stores/asked-goals"
import { closeEntry, lockEntry } from "./stores/entry"
import { clearSearch } from "./stores/entry-search"
import { useLock } from "./stores/lock"
import { useNotice } from "./stores/notice"

/** The answers that are on the device. */
export interface Cached {
  /** Shows an answer as it will be. One that nobody has asked for yet is left alone. */
  update: <I extends z.ZodType, O>(
    contract: Contract<I, O>,
    input: z.input<I>,
    next: (now: O) => O,
  ) => void
}

export interface Change {
  /** Shows what the change will do, before the server has answered. */
  preview: (cached: Cached) => void
  /** Sends it, then says what it came to. It is stopped when the answer matters to nobody. */
  send: (stopped: AbortSignal) => Promise<() => void>
  /** Says itself why it was not stored. Without it, a notice does. */
  refused?: (why: string, about: { mayBeStored: boolean }) => void
}

interface Confirmed {
  key: QueryKey
  data: unknown
  /** When the server gave it. What is changed on the device since does not make it newer. */
  updatedAt: number
}

/** Changes that wait for their answer, the first one sent, and what the server said before them. */
interface Line {
  changes: Change[]
  confirmed: Map<string, Confirmed>
  stop: AbortController
}
/* Not TanStack's mutations: those keep what was sent for as long as the page is open. */
const lines = new WeakMap<QueryClient, Line>()

/** Runs a preview over answers that are read and written with the given functions. */
function run(
  { preview }: Change,
  read: (key: QueryKey) => unknown,
  write: (key: QueryKey, data: unknown) => void,
): void {
  preview({
    update: (contract, input, next) => {
      const key = queryKeys.answer(contract, input)
      // The contract's own answer is what is kept under its key.
      const now = read(key) as Parameters<typeof next>[0] | undefined
      if (now !== undefined) write(key, next(now))
    },
  })
}

function show(client: QueryClient, { confirmed }: Line, change: Change): void {
  run(
    change,
    (key) => {
      // An older answer that is still on its way must not land on top of the change.
      void client.cancelQueries({ queryKey: key, exact: true })
      const state = client.getQueryState(key)
      // One that could not be read again is old, and a change to it would make it look new.
      return state?.status === "success" ? state.data : undefined
    },
    (key, data) => {
      const hash = JSON.stringify(key)
      const updatedAt = client.getQueryState(key)?.dataUpdatedAt ?? 0
      if (!confirmed.has(hash))
        confirmed.set(hash, { key, data: client.getQueryData(key), updatedAt })
      client.setQueryData(key, data, { updatedAt })
    },
  )
}

const confirm = ({ confirmed }: Line, change: Change) => {
  run(
    change,
    (key) => confirmed.get(JSON.stringify(key))?.data,
    (key, data) => {
      const updatedAt = confirmed.get(JSON.stringify(key))?.updatedAt ?? 0
      confirmed.set(JSON.stringify(key), { key, data, updatedAt })
    },
  )
}

/**
 * Takes back the first change and all that wait behind it. They were made on a screen that showed
 * the first as done, and carry the version it would have made. Another device may have made that
 * version by now, so sending them could write over what is stored there.
 */
function takeBack(client: QueryClient, { changes, confirmed }: Line, error: unknown): void {
  for (const { key, data, updatedAt } of confirmed.values()) {
    client.setQueryData(key, data, { updatedAt })
  }
  const why = error instanceof ApiError ? error.message : "Something went wrong."
  const message =
    changes.length > 1 ? `${why} What you changed after it was not saved either.` : why
  // Those behind the first were never sent.
  changes.forEach(({ refused }, place) => {
    refused?.(message, { mayBeStored: place === 0 && mayBeStored(error) })
  })
  if (changes.some(({ refused }) => refused !== undefined)) return
  // It can still be stored once somebody says which goal it came from.
  const isUnsaid = error instanceof ApiError && error.code === "goals"
  const onRetry =
    mayWorkLater(error) || isUnsaid
      ? () => {
          for (const change of changes) make(client, change)
        }
      : null
  useNotice.setState({ notice: { kind: "refused", message, onRetry } })
}

async function sendAll(client: QueryClient, line: Line): Promise<void> {
  const { signal } = line.stop
  for (let change = line.changes[0]; change !== undefined; change = line.changes[0]) {
    try {
      const say = await change.send(signal)
      if (signal.aborted) return
      confirm(line, change)
      line.changes.shift()
      say()
    } catch (error) {
      if (signal.aborted || lockIfTold(client, error)) return
      takeBack(client, line, error)
      break
    }
  }
  lines.delete(client)
  // A change can touch any figure in the app, so all of them are read again.
  void client.invalidateQueries()
}

/** Shows a change at once and sends it after those that wait. Two at once would be busy. */
export function make(client: QueryClient, change: Change): void {
  const waiting = lines.get(client)
  const line: Line = waiting ?? {
    changes: [],
    confirmed: new Map(),
    stop: new AbortController(),
  }
  line.changes.push(change)
  show(client, line, change)
  if (waiting !== undefined) return
  lines.set(client, line)
  void sendAll(client, line)
}

/** Whether an answer that is read now could miss a change that is on its way. */
export const isWaiting = (client: QueryClient): boolean => lines.has(client)

/** Locks if the server says that this device is locked or signed out. */
export function lockIfTold(client: QueryClient, error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.code !== "locked" && error.code !== "signed_out") return false
  closeApp(client, error.code)
  return true
}

/**
 * Takes everything personal out of memory and off the screen. What waits is not sent any more, and
 * an answer that still arrives is ignored.
 */
export function closeApp(client: QueryClient, state: "locked" | "signed_out"): void {
  const line = lines.get(client)
  if (line !== undefined) {
    lines.delete(client)
    // Emptied, not only let go: until its request has ended, `sendAll` holds on to it.
    line.changes.length = 0
    line.confirmed.clear()
    line.stop.abort()
  }
  client.removeQueries({ type: "inactive" })
  // Those on screen stay without their answer. Taking them away would leave it standing there.
  for (const query of client.getQueryCache().getAll()) {
    query.reset()
    // A query also keeps what it had before its last read, until something is written by hand.
    query.setData(undefined, { manual: true })
    query.reset()
  }
  useNotice.setState({ notice: null })
  forgetGoals()
  clearSearch()
  if (state === "locked") lockEntry()
  else closeEntry()
  useLock.setState({ state })
}
