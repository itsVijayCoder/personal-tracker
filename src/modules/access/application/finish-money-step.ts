import { type MoneyReader, toLists } from "@/modules/money/application"
import { isCounted, mayBeUsual } from "@/modules/money/domain"
import type { StoredSettings } from "@/modules/settings/domain"
import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { isBefore, type MoneyStepInput, stepAfter } from "../domain"

type Choice = Partial<Pick<StoredSettings, "cushion" | "payAccountId">>

/**
 * Stores what a step of set-up chose, and which one comes next, so that any device goes on there.
 * The last one sets the day from which averages count. A step that was done before stays as it was:
 * an old screen, or one whose answer was lost, only hears whether the same is stored.
 */
export const makeFinishMoneyStep =
  (ports: {
    money: Pick<MoneyReader, "lists">
    commit: Committer<{ settings: StoredSettings }>
  }): UseCase<MoneyStepInput, { changeId: null; isTaken: boolean }> =>
  async (input, context) => {
    const { today } = context
    const stored = await ports.money.lists(today)
    const { settings: before } = stored
    const accounts = toLists(stored, today).accounts.filter(({ closed }) => !closed)
    if (isBefore(before.setUpNext, input.step)) {
      throw new AppError("rule", "The steps before this one come first.")
    }
    if (input.step === "accounts" && !accounts.some(isCounted)) {
      throw new AppError("rule", "Add the account you spend from first.")
    }

    let choice: Choice = {}
    if (input.step === "income") choice = { cushion: input.cushion }
    if (input.step === "usual") {
      const { payAccountId } = input
      const isGood = accounts.some((one) => one.id === payAccountId && mayBeUsual(one))
      if (!isGood) throw new AppError("rule", "Choose an account or a card that you pay with.")
      choice = { payAccountId }
    }

    const isDone = before.trackingSince !== null || input.step !== before.setUpNext
    if (isDone) {
      const isTaken =
        (choice.cushion ?? before.cushion) === before.cushion &&
        (choice.payAccountId ?? before.payAccountId) === before.payAccountId
      return { changeId: null, isTaken }
    }
    const next = stepAfter(input.step)
    const after: StoredSettings = {
      ...{ ...before, ...choice },
      ...(next === null ? { trackingSince: today } : { setUpNext: next }),
    }
    await ports.commit.commit(
      [{ op: "update", table: "settings", before, after }],
      { label: "Set-up", undo: false },
      context,
    )
    return { changeId: null, isTaken: true }
  }
