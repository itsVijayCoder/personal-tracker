import { QueryObserver } from "@tanstack/react-query"
import { setImmediate } from "node:timers/promises"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as z from "zod"
import { contract } from "@/shared/contract"
import { refuse } from "../../tests/helpers/fake-server"
import { call } from "./api"
import { make } from "./changes"
import { makeQueryClient } from "./query-client"
import { queryKeys } from "./query-keys"

setFlagsFromString("--expose-gc")
const collect = runInNewContext("gc") as () => void

interface Note {
  title: string
}
const input = z.object({ title: z.string() })
const save = contract<Note>()({
  method: "POST",
  path: "/api/test/save",
  access: "unlocked",
  input,
})
const read = contract<Note>()({
  method: "GET",
  path: "/api/test/read",
  access: "unlocked",
  input: z.object({}),
})

/** Requests that have no answer yet. The browser holds on to those, so the test does too. */
const open = new Set<(why: DOMException) => void>()
afterEach(() => {
  vi.unstubAllGlobals()
  open.clear()
})

/** Two changes of a note on screen: one is on its way and one waits. Then a read says `code`. */
async function lockWithTwoWaiting(
  code: "locked" | "signed_out",
  sent: (signal: AbortSignal | null | undefined) => Promise<Response>,
) {
  let reads = 0
  vi.stubGlobal("fetch", (path: string, { signal }: RequestInit) => {
    if (path === save.path) return sent(signal)
    return Promise.resolve(++reads < 3 ? Response.json({ title: "Tea" }) : refuse(code, "Unlock."))
  })
  const client = makeQueryClient()
  const observer = new QueryObserver(client, {
    queryKey: queryKeys.answer(read, {}),
    queryFn: () => call(read, {}),
  })
  observer.subscribe(() => undefined)
  await client.refetchQueries()
  await client.refetchQueries()

  const refs: Record<string, WeakRef<object>> = {}
  const change = (name: string) => {
    const given: Note = { title: name }
    refs[name] = new WeakRef(given)
    make(client, {
      preview: (cached) => {
        cached.update(read, {}, () => given)
      },
      send: async (signal) => {
        await call(save, given, { signal })
        return () => undefined
      },
    })
  }
  // The query client keeps copies, so these are its own.
  const onScreen = () => new WeakRef(client.getQueryData<Note>(queryKeys.answer(read, {})) ?? {})
  refs.confirmed = onScreen()
  change("first")
  change("second")
  refs.shown = onScreen()
  await client.refetchQueries()
  return { refs, client, observer }
}

const left = async (refs: Record<string, WeakRef<object>>) => {
  for (let round = 0; round < 5; round++) {
    await setImmediate()
    collect()
  }
  return Object.keys(refs).filter((name) => refs[name]?.deref() !== undefined)
}

describe.each(["locked", "signed_out"] as const)("after %s nothing stays in memory", (code) => {
  it("of what was on its way, what waited and what was there before", async () => {
    const { refs, client, observer } = await lockWithTwoWaiting(
      code,
      (signal) =>
        new Promise((_, reject) => {
          open.add(reject)
          signal?.addEventListener("abort", () => {
            open.delete(reject)
            reject(new DOMException("Stopped", "AbortError"))
          })
        }),
    )
    expect(await left(refs)).toEqual([])
    expect(observer.getCurrentResult().data).toBeUndefined()
    expect(client.getQueryCache().getAll()).toHaveLength(1)
  })

  it("but a request that cannot be stopped", async () => {
    const { refs, client, observer } = await lockWithTwoWaiting(
      code,
      () => new Promise((_, reject) => open.add(reject)),
    )
    expect(await left(refs)).toEqual(["first"])
    expect(observer.getCurrentResult().data).toBeUndefined()
    expect(client.getQueryCache().getAll()).toHaveLength(1)
  })
})
