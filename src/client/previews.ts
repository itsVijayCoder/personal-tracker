import type { QueryClient, QueryKey } from "@tanstack/react-query"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { queryKeys } from "./query-keys"

/** The answers that are on the device. */
export interface Cached {
  /** Shows an answer as it will be. One that nobody has asked for yet is left alone. */
  update: <I extends z.ZodType, O>(
    contract: Contract<I, O>,
    input: z.input<I>,
    next: (now: O) => O,
  ) => void
}

/** Shows what a change will do, before the server has answered. */
export type Preview = (cached: Cached) => void

/** Changes that wait for their answer, and what the server had said before any of them. */
interface Waiting {
  previews: Preview[]
  confirmed: Map<string, { key: QueryKey; data: unknown }>
}
const waitingIn = new WeakMap<QueryClient, Waiting>()

const nothing = (): Waiting => ({ previews: [], confirmed: new Map() })

/** Runs a preview over answers that are read and written with the given functions. */
const run = (
  preview: Preview,
  read: (key: QueryKey) => unknown,
  write: (key: QueryKey, data: unknown) => void,
) => {
  preview({
    update: (contract, input, next) => {
      const key = queryKeys.answer(contract, input)
      // The contract's own answer is what is kept under its key.
      const now = read(key) as Parameters<typeof next>[0] | undefined
      if (now !== undefined) write(key, next(now))
    },
  })
}

function showIn(client: QueryClient, { confirmed }: Waiting, preview: Preview): void {
  run(
    preview,
    (key) => {
      // An older answer that is still on its way must not land on top of the change.
      void client.cancelQueries({ queryKey: key, exact: true })
      return client.getQueryData(key)
    },
    (key, data) => {
      const hash = JSON.stringify(key)
      if (!confirmed.has(hash)) confirmed.set(hash, { key, data: client.getQueryData(key) })
      client.setQueryData(key, data)
    },
  )
}

/** Shows a change that is about to be sent. */
export function show(client: QueryClient, preview: Preview): void {
  const waiting = waitingIn.get(client) ?? nothing()
  waitingIn.set(client, waiting)
  waiting.previews.push(preview)
  showIn(client, waiting, preview)
}

/**
 * Ends the wait of a change. A stored one becomes part of what is confirmed. A refused one is taken
 * out, and those that still wait are shown again without it. Says false if the change was forgotten
 * in the meantime, because the app was locked.
 */
export function settle(client: QueryClient, preview: Preview, stored: boolean): boolean {
  const waiting = waitingIn.get(client)
  const place = waiting?.previews.indexOf(preview) ?? -1
  if (waiting === undefined || place < 0) return false
  waiting.previews.splice(place, 1)

  const { confirmed, previews } = waiting
  if (stored) {
    run(
      preview,
      (key) => confirmed.get(JSON.stringify(key))?.data,
      (key, data) => confirmed.set(JSON.stringify(key), { key, data }),
    )
  } else {
    for (const { key, data } of confirmed.values()) client.setQueryData(key, data)
    for (const other of previews) showIn(client, waiting, other)
  }

  if (previews.length === 0) {
    waitingIn.delete(client)
    // A change can touch any figure in the app, so all of them are read again.
    void client.invalidateQueries()
  }
  return true
}

/** Whether an answer that is read now could miss a change that is on its way. */
export const isWaiting = (client: QueryClient): boolean => waitingIn.has(client)

/** Takes everything personal out of memory and off the screen. What still arrives is ignored. */
export function forget(client: QueryClient): void {
  waitingIn.delete(client)
  client.removeQueries({ type: "inactive" })
  // Those on screen stay without their answer. Taking them away would leave it standing there.
  for (const query of client.getQueryCache().getAll()) query.reset()
}
