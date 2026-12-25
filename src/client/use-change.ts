"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import type * as z from "zod"
import { settingsContracts } from "@/modules/settings/domain"
import type { Contract } from "@/shared/contract"
import { ApiError, call, mayWorkLater } from "./api"
import { type Cached, type Preview, settle, show } from "./previews"
import { useNotice } from "./stores/notice"

interface Does<Input, Result> {
  preview: (cached: Cached, input: Input) => void
  onStored: (result: Result, input: Input) => void
}

/** Sends changes one after the other, each on top of the one before, and shows them at once. */
function useSend<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  { preview, onStored }: Does<z.input<I>, O>,
) {
  const client = useQueryClient()
  const sending = useMutation({
    // One queue for everything: two changes at once would only make each other busy.
    scope: { id: "changes" },
    mutationFn: (input: z.input<I>) => call(contract, input),
    onMutate: (input): Preview => {
      const shown: Preview = (cached) => {
        preview(cached, input)
      }
      show(client, shown)
      return shown
    },
    onSuccess: (result, input, shown) => {
      if (settle(client, shown, true)) onStored(result, input)
    },
    onError: (error, input, shown) => {
      if (shown === undefined || !settle(client, shown, false)) return
      const message = error instanceof ApiError ? error.message : "Something went wrong."
      const onRetry = mayWorkLater(error)
        ? () => {
            sending.mutate(input)
          }
        : null
      useNotice.setState({ notice: { kind: "refused", message, onRetry } })
    },
  })
  return sending
}

const showsNothing = () => undefined

/**
 * Changes something: `update` shows it at once, `message` says it when it is stored, with Undo. A
 * refusal brings the old value back and says why.
 */
export function useChange<I extends z.ZodType, O extends { changeId: string | null }>(
  contract: Contract<I, O>,
  options: {
    update: (cached: Cached, input: z.input<I>) => void
    message: (result: O, input: z.input<I>) => string
  },
) {
  const undo = useSend(settingsContracts.undo, { preview: showsNothing, onStored: showsNothing })
  return useSend(contract, {
    preview: options.update,
    onStored: (result, input) => {
      const { changeId } = result
      const onUndo =
        changeId === null
          ? null
          : () => {
              undo.mutate({ changeId })
            }
      useNotice.setState({
        notice: { kind: "stored", message: options.message(result, input), onUndo },
      })
    },
  })
}
