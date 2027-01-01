import { create } from "zustand"
import type { FromGoal, GoalsQuestion } from "@/modules/money/domain"

type Answer = readonly FromGoal[] | null

/** "Which goal did it come from?", while a change waits. Changes go one after the other, so there is one. */
interface AskedGoals {
  /** Stays while its sheet goes away. */
  question: GoalsQuestion | null
  isOpen: boolean
  /** Another one for each question, so that its form starts again. */
  times: number
  /** The answer is on its way. */
  isSent: boolean
  /** Null when nobody wants to say. The change is then not stored. */
  answer: (from: Answer) => void
  /** What is open now, the last one on top. The question is asked there. */
  hosts: readonly string[]
}

const atRest = { question: null, isOpen: false, isSent: false, answer: () => undefined }

export const useAskedGoals = create<AskedGoals>()(() => ({ ...atRest, times: 0, hosts: [] }))
const { setState } = useAskedGoals

/** Asks, and waits for the answer. When the change matters to nobody any more, nothing is left of it. */
export const askGoals = (question: GoalsQuestion, stopped: AbortSignal): Promise<Answer> =>
  new Promise((resolve) => {
    const leave = () => {
      setState(atRest)
      resolve(null)
    }
    if (stopped.aborted) {
      leave()
      return
    }
    stopped.addEventListener("abort", leave, { once: true })
    setState(({ times }) => ({
      ...{ question, isOpen: true, isSent: false, times: times + 1 },
      answer: (from) => {
        setState(from === null ? { isOpen: false } : { isSent: true })
        resolve(from)
      },
    }))
  })

/** The change is stored, or it was refused for another reason. */
export const doneAsking = (): void => {
  setState({ isOpen: false })
}

/** Leaves no name and no amount behind. */
export const forgetGoals = (): void => {
  setState(atRest)
}

/** Says that something is open on which the question can stand. Gives back how to take that away. */
export const hostGoals = (id: string): (() => void) => {
  setState(({ hosts }) => ({ hosts: [...hosts, id] }))
  return () => {
    setState(({ hosts }) => ({ hosts: hosts.filter((one) => one !== id) }))
  }
}
