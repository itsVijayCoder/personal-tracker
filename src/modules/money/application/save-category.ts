import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type Category,
  type CategoryInput,
  categoryProblems,
  isInside,
  isUsedCategory,
  type StarterKey,
} from "../domain"
import { toLists } from "./listed"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { named, newRow, refuseProblems, rowToSave, seen } from "./rows"

type Changes = Change<MoneyRows>[]

/** Where an entry goes that fits nowhere else, so they always stay, whatever they are called. */
const alwaysThere: readonly (StarterKey | null)[] = ["other", "other-income"]

/** The new one in front of "Other", and those behind it one further. */
function addMain(stored: StoredLists, row: Omit<Category, "position">): Changes {
  const main = stored.categories.filter(
    ({ kind, parentId }) => kind === row.kind && parentId === null,
  )
  const other = main.findIndex(({ starter }) => alwaysThere.includes(starter))
  const position = other === -1 ? main.length : other
  return [
    ...main.slice(position).map((before, index) => ({
      op: "update" as const,
      table: "categories" as const,
      before,
      after: { ...before, position: position + 1 + index },
    })),
    { op: "insert", table: "categories", row: { ...row, position } },
  ]
}

/** Smaller ones that were added, changed or left out. What was in those goes to the main one. */
function changeSmaller(stored: StoredLists, { id: parentId, kind, smaller }: CategoryInput) {
  const there = stored.categories.filter((one) => one.parentId === parentId)
  const kept = smaller.map(({ id, name }, position): Changes[number] => {
    const before = there.find((one) => one.id === id)
    if (before === undefined) {
      const fixed = { kind, parentId, icon: null, hidden: false, starter: null }
      const row = { ...newRow(id), ...named(name), ...fixed, position }
      return { op: "insert", table: "categories", row }
    }
    return {
      op: "update",
      table: "categories",
      before,
      after: { ...before, ...named(name), position },
    }
  })

  const gone = there.filter(({ id }) => !smaller.some((one) => one.id === id))
  const homeless = stored.items.filter(({ categoryId }) => gone.some(({ id }) => id === categoryId))
  const changes: Changes = [
    ...homeless.map((before) => ({
      op: "update" as const,
      table: "items" as const,
      before,
      after: { ...before, categoryId: parentId },
    })),
    // Those that go make room for a new one of the same name.
    ...gone.map((before) => ({ op: "delete" as const, table: "categories" as const, before })),
    ...kept,
  ]
  return { changes, moved: homeless.length }
}

/**
 * Stores a main category with its smaller ones. The main one is written even if only a smaller one
 * changed, so that its version stands for all of them when two devices edit it.
 */
export const makeSaveCategory =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<CategoryInput, { changeId: string | null; moved: number }> =>
  async (input, context) => {
    const stored = await money.lists()
    const { before, isRepeated } = rowToSave(stored.categories, input)
    if (isRepeated) return { changeId: null, moved: 0 }
    refuseProblems({ ...categoryProblems(input, toLists(stored, context.today).categories) })

    const { id, kind, name, icon } = input
    const { changes, moved } = changeSmaller(stored, input)
    const main: Changes =
      before === null
        ? addMain(stored, {
            ...newRow(id),
            ...named(name),
            kind,
            parentId: null,
            icon,
            hidden: false,
            starter: null,
          })
        : [
            {
              op: "update",
              table: "categories",
              before,
              after: { ...before, ...named(name), icon },
            },
          ]
    const about = { label: name, undo: true }
    return { ...(await commit.commit([...main, ...changes], about, context)), moved }
  }

/** Hides a category that is used, so that old entries keep theirs. One that is not used goes. */
export const makeRemoveCategory =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<
    { id: string; version: number },
    { changeId: string | null; deleted: boolean }
  > =>
  async (given, context) => {
    const stored = await money.lists()
    const before = seen(stored.categories, given)
    if (before.parentId !== null) throw new AppError("rule", isInside)
    if (alwaysThere.includes(before.starter)) {
      throw new AppError("rule", `${before.name} always stays.`)
    }
    const deleted = !isUsedCategory(toLists(stored, context.today).categories, before.id)
    const inside = stored.categories.filter(({ parentId }) => parentId === before.id)
    const changes: Changes = deleted
      ? [...inside, before].map((row) => ({ op: "delete", table: "categories", before: row }))
      : [{ op: "update", table: "categories", before, after: { ...before, hidden: true } }]
    const about = { label: before.name, undo: true }
    return { ...(await commit.commit(changes, about, context)), deleted }
  }

/** Brings a hidden category back, with the smaller ones that it had. */
export const makeShowCategory =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<{ id: string; version: number }, { changeId: string | null }> =>
  async (given, context) => {
    const stored = await money.lists()
    const before = seen(stored.categories, given)
    if (!before.hidden) return { changeId: null }
    const isTaken = stored.categories.some(
      ({ hidden, kind, parentId, nameKey }) =>
        !hidden && kind === before.kind && parentId === null && nameKey === before.nameKey,
    )
    if (isTaken) {
      throw new AppError(
        "rule",
        "You already have a category with that name. Rename that one first.",
      )
    }
    const after = { ...before, hidden: false }
    return commit.commit(
      [{ op: "update", table: "categories", before, after }],
      { label: before.name, undo: true },
      context,
    )
  }
