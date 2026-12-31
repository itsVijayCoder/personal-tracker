import type { UseCase } from "@/shared/use-case"
import type { MoneyPorts } from "./ports"
import { jobOn } from "./store"

/**
 * Takes the bills as paid whose day has passed, each on the day it was due, and brings what is
 * assumed for the bills of cards to what the facts say. Income waits for a person, and so does what
 * somebody said is not paid yet. A transfer to a card whose bill is taken as paid may be for that
 * bill. So its date is opened for a person as well. When the goals then hold more than there is, Plan
 * asks which one it came from. It pays nobody back, and only puts away what was paid back long ago.
 */
export const makeAssumeBills =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { settled: number }> =>
  async (_input, context) => {
    const { own, following, settled } = jobOn(await money.lists(context.today), context)
    await commit.commit([...own, ...following], { label: "Bills", undo: false }, context)
    return { settled }
  }
