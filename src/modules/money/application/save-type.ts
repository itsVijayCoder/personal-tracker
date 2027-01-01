import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { type AccountType, behaviourOf, type TypeInput, typeProblems, usesOfType } from "../domain"
import { toLists } from "./listed"
import type { MoneyPorts } from "./ports"
import { lastOf, named, newRow, refuseProblems, rowToSave, seen } from "./rows"

export const makeSaveType =
  ({ money, commit }: MoneyPorts): UseCase<TypeInput, { changeId: string | null }> =>
  async (input, context) => {
    const stored = await money.lists(context.today)
    const { before, isRepeated } = rowToSave(stored.types, input)
    if (isRepeated) return { changeId: null }
    refuseProblems({ ...typeProblems(input, toLists(stored, context.today)) })

    const { id, name, icon, behaviour } = input
    const start = { ...newRow(id), position: lastOf(stored.types), cash: false }
    // Nobody takes cash out into what is a card, a loan or set aside by now.
    const cash = before?.cash === true && behaviourOf(behaviour).mayCount
    const row: AccountType = { ...(before ?? start), ...named(name), icon, behaviour, cash }
    return commit.commit(
      [
        before === null
          ? { op: "insert", table: "accountTypes", row }
          : { op: "update", table: "accountTypes", before, after: row },
      ],
      { label: name, undo: true },
      context,
    )
  }

export const makeRemoveType =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<{ id: string; version: number }, { changeId: string | null }> =>
  async (given, context) => {
    const stored = await money.lists(context.today)
    const before = seen(stored.types, given)
    const uses = usesOfType(toLists(stored, context.today), before.id)
    if (uses > 0) {
      const accounts = uses === 1 ? "1 account uses" : `${String(uses)} accounts use`
      throw new AppError(
        "rule",
        `${accounts} this type. Give ${uses === 1 ? "it" : "them"} another one first.`,
      )
    }
    return commit.commit(
      [{ op: "delete", table: "accountTypes", before }],
      { label: before.name, undo: true },
      context,
    )
  }
