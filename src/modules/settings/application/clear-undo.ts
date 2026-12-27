import type { UseCase } from "@/shared/use-case"
import { undoEndsBy } from "../domain"
import type { ChangeCleaner } from "./ports"

/** Throws away the records of changes that are too old to be undone. */
export const makeClearUndo =
  ({ oldChanges }: { oldChanges: ChangeCleaner }): UseCase<unknown, null> =>
  async (_input, { now }) => {
    await oldChanges.clear(undoEndsBy(now))
    return null
  }
