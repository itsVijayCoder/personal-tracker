import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  alwaysStays,
  type Category,
  type CategoryInput,
  categoryProblems,
  isInside,
  isUsedCategory,
} from "../domain"
import { teachInstead } from "./learned-words"
import { toLists } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { lastOf, named, newRow, refuseProblems, rowToSave, seen } from "./rows"

type Changes = Change<MoneyRows>[]

/** The new one takes the place of "Other", and what is from there on moves one further. */
function addMain(stored: StoredLists, row: Omit<Category, "position">): Changes {
  const main = stored.categories.filter(
    ({ kind, parentId }) => kind === row.kind && parentId === null,
  )
  const other = main.findIndex(alwaysStays)
  const behind = other === -1 ? [] : main.slice(other)
  const position = behind[0]?.position ?? lastOf(main)
  return [
    ...behind.map((before) => ({
      op: "update" as const,
      table: "categories" as const,
      before,
      after: { ...before, position: before.position + 1 },
    })),
    { op: "insert", table: "categories", row: { ...row, position } },
  ]
}

/** Smaller ones that were added, changed or left out. What was in those goes to the main one. */
async function changeSmaller(
  stored: StoredLists,
  { id: parentId, kind, smaller }: CategoryInput,
  { entriesIn }: Pick<MoneyReader, "entriesIn">,
) {
  const { categories, items, entryUses } = stored
  const there = categories.filter((one) => one.parentId === parentId)
  const kept = smaller.map(({ id, name }, position): Changes[number] => {
    const before = there.find((one) => one.id === id)
    if (before === undefined) {
      const fixed = { kind, parentId, icon: null, hidden: false, starter: null, budget: null }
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
  const homeless = items.filter(({ categoryId }) => gone.some(({ id }) => id === categoryId))
  const withEntries = gone
    .map(({ id }) => id)
    .filter((id) => entryUses.some(({ categoryId }) => categoryId === id))
  const entries = withEntries.length === 0 ? [] : await entriesIn(withEntries)
  const changes: Changes = [
    ...homeless.map((before) => ({
      op: "update" as const,
      table: "items" as const,
      before,
      after: { ...before, categoryId: parentId },
    })),
    ...withEntries.map((from) => ({
      op: "repoint" as const,
      table: "transactions" as const,
      column: "categoryId" as const,
      ids: entries.filter(({ categoryId }) => categoryId === from).map(({ id }) => id),
      from,
      to: parentId,
    })),
    ...teachInstead(
      stored,
      gone.map(({ id }) => id),
      parentId,
    ),
    // Those that go make room for a new one of the same name.
    ...gone.map((before) => ({ op: "delete" as const, table: "categories" as const, before })),
    ...kept,
  ]
  return { changes, moved: homeless.length + entries.length }
}

/**
 * Stores a main category with its smaller ones. The main one is written even if only a smaller one
 * changed, so that its version stands for all of them when two devices edit it.
 */
export const makeSaveCategory =
  ({
    money,
    commit,
  }: MoneyPorts & {
    money: Pick<MoneyReader, "entriesIn">
  }): UseCase<CategoryInput, { changeId: string | null; moved: number }> =>
  async (input, context) => {
    const stored = await money.lists(context.today)
    const { before, isRepeated } = rowToSave(stored.categories, input)
    if (isRepeated) return { changeId: null, moved: 0 }
    refuseProblems({ ...categoryProblems(input, toLists(stored, context.today).categories) })

    const { id, kind, name, icon, budget } = input
    const { changes, moved } = await changeSmaller(stored, input, money)
    const main: Changes =
      before === null
        ? addMain(stored, {
            ...newRow(id),
            ...named(name),
            kind,
            parentId: null,
            icon,
            budget,
            hidden: false,
            starter: null,
          })
        : [
            {
              op: "update",
              table: "categories",
              before,
              after: { ...before, ...named(name), icon, budget },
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
    const stored = await money.lists(context.today)
    const before = seen(stored.categories, given)
    if (before.parentId !== null) throw new AppError("rule", isInside)
    if (alwaysStays(before)) {
      throw new AppError("rule", `${before.name} always stays.`)
    }
    const deleted = !isUsedCategory(toLists(stored, context.today).categories, before.id)
    const inside = stored.categories.filter(({ parentId }) => parentId === before.id)
    const changes: Changes = deleted
      ? [
          ...teachInstead(
            stored,
            [...inside, before].map(({ id }) => id),
            null,
          ),
          ...[...inside, before].map(
            (row) => ({ op: "delete", table: "categories", before: row }) as const,
          ),
        ]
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
    const stored = await money.lists(context.today)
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
