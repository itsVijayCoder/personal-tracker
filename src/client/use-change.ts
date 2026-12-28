"use client"

import { useQueryClient } from "@tanstack/react-query"
import type * as z from "zod"
import { settingsContracts } from "@/modules/settings/domain"
import type { Contract } from "@/shared/contract"
import { call } from "./api"
import { type Cached, type Change, make } from "./changes"
import { type Notice, useNotice } from "./stores/notice"

/** Takes a change back. What was there before is not known here, so it is read again. */
const undoOf = (changeId: string): Change => ({
  preview: () => undefined,
  send: async (stopped) => {
    await call(settingsContracts.undo, { changeId }, { signal: stopped })
    return () => undefined
  },
})

/** What a form does that waits for the answer. What it leaves out is said as always. */
export interface Asker {
  /** Shows more of it at once than the change itself knows. */
  update?: (cached: Cached) => void
  stored?: (notice: Extract<Notice, { kind: "stored" }>) => void
  refused?: Change["refused"]
}

/** How a change is shown at once, and said once it is stored. */
interface Shown<I, O> {
  update: (cached: Cached, input: I) => void
  message: (result: O, input: I) => string
}

/**
 * Sends a change by any contract: `update` shows it at once, `message` says it when it is stored,
 * with Undo. A refusal brings the old value back and says why.
 */
export function useSend() {
  const client = useQueryClient()
  return <I extends z.ZodType, O extends { changeId: string | null }>(
    contract: Contract<I, O>,
    input: z.input<I>,
    { update, message }: Shown<z.input<I>, O>,
    { update: more, stored, refused }: Asker = {},
  ): void => {
    make(client, {
      ...(refused && { refused }),
      preview: (cached) => {
        update(cached, input)
        more?.(cached)
      },
      send: async (stopped) => {
        const result = await call(contract, input, { signal: stopped })
        const { changeId } = result
        const onUndo =
          changeId === null
            ? null
            : () => {
                make(client, undoOf(changeId))
              }
        return () => {
          const notice = { kind: "stored", message: message(result, input), onUndo } as const
          if (stored === undefined) useNotice.setState({ notice })
          else stored(notice)
        }
      },
    })
  }
}

/** The same for one kind of change, wherever it is made. */
export function useChange<I extends z.ZodType, O extends { changeId: string | null }>(
  contract: Contract<I, O>,
  shown: Shown<z.input<I>, O>,
) {
  const send = useSend()
  return {
    mutate: (input: z.input<I>, asker?: Asker) => {
      send(contract, input, shown, asker)
    },
  }
}
