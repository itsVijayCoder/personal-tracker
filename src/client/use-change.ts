"use client"

import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import type * as z from "zod"
import { questionIn } from "@/modules/money/domain"
import { settingsContracts } from "@/modules/settings/domain"
import type { Contract } from "@/shared/contract"
import { ApiError, call } from "./api"
import { type Cached, type Change, make } from "./changes"
import { askGoals, doneAsking } from "./stores/asked-goals"
import { type Notice, useNotice } from "./stores/notice"

/** Not a failure: somebody closed the question. What they did is still there to be sent again. */
const notSaid = () =>
  new ApiError("goals", "Not saved. Say which goal it came from, and it can be.")

/**
 * Sends a change. When it would leave the goals with more than there is, it asks which one it came
 * from and sends it again with the answer, for as long as the server has to know.
 */
async function sendAsking<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
  stopped: AbortSignal,
): Promise<O> {
  let given = input
  try {
    for (;;) {
      try {
        return await call(contract, given, { signal: stopped })
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "goals") throw error
        const fromGoals = await askGoals(questionIn(error.detail), stopped)
        if (fromGoals === null) throw notSaid()
        // Every contract that is answered with this question takes the answer.
        given = Object.assign({}, input, { fromGoals })
      }
    }
  } finally {
    doneAsking()
  }
}

interface Stored {
  changeId: string | null
  /** Goals that more was taken out of than they held. Nobody asked for that, so it is said. */
  emptied?: readonly string[]
}
const aboutGoals = ({ emptied = [] }: Stored) =>
  emptied.map((name) => `. ${name} holds nothing now`).join("")

/** Takes a change back. What was there before is not known here, so it is read again. */
export const undoOf = (changeId: string): Change => ({
  preview: () => undefined,
  send: async (stopped) => {
    const result = await sendAsking(settingsContracts.undo, { changeId }, stopped)
    const more = aboutGoals(result)
    return () => {
      if (more === "") return
      useNotice.setState({ notice: { kind: "stored", message: `Undone${more}`, onUndo: null } })
    }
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

/** A change by any contract, as it waits in line. */
export const changeOf = <I extends z.ZodType, O extends Stored>(
  client: QueryClient,
  contract: Contract<I, O>,
  input: z.input<I>,
  { update, message }: Shown<z.input<I>, O>,
  { update: more, stored, refused }: Asker = {},
): Change => ({
  ...(refused && { refused }),
  preview: (cached) => {
    update(cached, input)
    more?.(cached)
  },
  send: async (stopped) => {
    const result = await sendAsking(contract, input, stopped)
    const { changeId } = result
    const onUndo =
      changeId === null
        ? null
        : () => {
            make(client, undoOf(changeId))
          }
    return () => {
      const said = `${message(result, input)}${aboutGoals(result)}`
      const notice = { kind: "stored", message: said, onUndo } as const
      if (stored === undefined) useNotice.setState({ notice })
      else stored(notice)
    }
  },
})

/**
 * Sends a change by any contract: `update` shows it at once, `message` says it when it is stored,
 * with Undo. A refusal brings the old value back and says why.
 */
export function useSend() {
  const client = useQueryClient()
  return <I extends z.ZodType, O extends Stored>(
    contract: Contract<I, O>,
    input: z.input<I>,
    shown: Shown<z.input<I>, O>,
    asker?: Asker,
  ): void => {
    make(client, changeOf(client, contract, input, shown, asker))
  }
}

/** The same for one kind of change, wherever it is made. */
export function useChange<I extends z.ZodType, O extends Stored>(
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
