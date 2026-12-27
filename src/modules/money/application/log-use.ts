import { mondayOf, type UseInput } from "@/modules/timeline/domain"
import { movedVersion } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { MoneyPorts } from "./ports"
import { gone, newRow } from "./rows"

/**
 * Says how often a subscription was used in one week. The count stands with the first item of its
 * series, so that a new price does not start it again.
 */
export const makeLogUse =
  ({ money, commit }: MoneyPorts): UseCase<UseInput, { changeId: string | null }> =>
  async ({ itemId, weekOf, count, version }, context) => {
    const { items, uses } = await money.lists(context.today)
    const item = items.find(({ id }) => id === itemId)
    if (item === undefined) throw gone()
    const { name, seriesId, tracksUse } = item
    if (!tracksUse) throw new AppError("rule", `The use of ${name} is not counted.`)
    if (weekOf > mondayOf(context.today)) throw new AppError("rule", "This week is still to come.")

    const before = uses.find((one) => one.itemId === seriesId && one.weekOf === weekOf)
    // It was stored already, and only the answer was lost.
    if (before?.count === count && before.version === version + 1) return { changeId: null }
    if ((before?.version ?? 0) !== version) throw movedVersion()
    const row = { ...newRow(), itemId: seriesId, weekOf, count }
    return commit.commit(
      [
        before === undefined
          ? { op: "insert", table: "usage", row }
          : { op: "update", table: "usage", before, after: { ...before, count } },
      ],
      { label: name, undo: true },
      context,
    )
  }
