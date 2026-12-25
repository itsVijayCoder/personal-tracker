"use client"

import { useQueryClient } from "@tanstack/react-query"
import type * as z from "zod"
import { settingsContracts } from "@/modules/settings/domain"
import type { Contract } from "@/shared/contract"
import { call } from "./api"
import { type Cached, type Change, make } from "./changes"
import { useNotice } from "./stores/notice"

/** Takes a change back. What was there before is not known here, so it is read again. */
const undoOf = (changeId: string): Change => ({
  preview: () => undefined,
  send: async (stopped) => {
    await call(settingsContracts.undo, { changeId }, { signal: stopped })
    return () => undefined
  },
})

/**
 * Changes something: `update` shows it at once, `message` says it when it is stored, with Undo. A
 * refusal brings the old value back and says why.
 */
export function useChange<I extends z.ZodType, O extends { changeId: string | null }>(
  contract: Contract<I, O>,
  {
    update,
    message,
  }: {
    update: (cached: Cached, input: z.input<I>) => void
    message: (result: O, input: z.input<I>) => string
  },
) {
  const client = useQueryClient()
  const mutate = (input: z.input<I>) => {
    make(client, {
      preview: (cached) => {
        update(cached, input)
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
          useNotice.setState({
            notice: { kind: "stored", message: message(result, input), onUndo },
          })
        }
      },
    })
  }
  return { mutate }
}
