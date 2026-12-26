import { categoryMeant, learnedAs } from "@/modules/entry/domain"
import type { Change } from "@/shared/commit"
import type { StoredEntry } from "../domain"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

/** Enough for years of corrections. Then the oldest one makes room. */
const most = 500

/**
 * What a note teaches that was saved under another category than the app would pick for it. Only when
 * somebody has just said so: a change of the amount teaches nothing.
 */
export function teach(
  { words, categories }: StoredLists,
  before: StoredEntry | null,
  { kind, note, categoryId }: StoredEntry,
): Change<MoneyRows>[] {
  const said = learnedAs(note)
  const isSame = before?.note === note && before.categoryId === categoryId
  if (categoryId === null || said === "" || isSame) return []
  // What somebody pays back is a transfer, and was spent on something all the same.
  const about = kind === "in" ? "in" : "out"
  if (categoryMeant(note, about, { words, categories }) === categoryId) return []

  const known = words.find((one) => one.kind === about && one.words === said)
  if (known !== undefined) {
    const after = { ...known, categoryId }
    return [{ op: "update", table: "categoryWords", before: known, after }]
  }
  const row = { ...newRow(), kind: about, words: said, categoryId } as const
  return [
    ...words
      .slice(0, Math.max(0, words.length + 1 - most))
      .map((oldest) => ({ op: "delete", table: "categoryWords", before: oldest }) as const),
    { op: "insert", table: "categoryWords", row },
  ]
}

/** What was learned about categories that go stands for the one that takes their place, if any. */
export const teachInstead = (
  { words }: StoredLists,
  gone: readonly string[],
  insteadId: string | null,
): Change<MoneyRows>[] =>
  words
    .filter(({ categoryId }) => gone.includes(categoryId))
    .map((before) =>
      insteadId === null
        ? { op: "delete", table: "categoryWords", before }
        : {
            op: "update",
            table: "categoryWords",
            before,
            after: { ...before, categoryId: insteadId },
          },
    )
