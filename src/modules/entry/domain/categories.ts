import type { StarterKey } from "@/modules/money/domain"
import { wordsOf } from "./words"

const spendingWords = {
  groceries:
    "grocery groceries vegetable vegetables fruit fruits milk rice paneer supermarket bigbasket blinkit",
  food: "food lunch dinner breakfast brunch coffee tea snack snacks swiggy zomato restaurant cake",
  travel: "travel metro cab uber ola fuel petrol bus train auto parking flight toll",
  health: "health medicine medicines doctor pharmacy clinic dentist blood",
  subscriptions: "subscription netflix spotify prime hotstar icloud gym membership hosting domain",
  house: "house rent plumber cleaning repair maid furniture",
  bills: "electric electricity water gas internet wifi phone recharge insurance emi",
  shopping: "shopping shirt shoes amazon flipkart headphones clothes bag gift",
  fun: "movie cinema book game concert party",
} as const satisfies Partial<Record<StarterKey, string>>
const incomeWords = {
  salary: "salary payday wages",
  freelance: "freelance invoice client",
  bonus: "bonus incentive",
  interest: "interest dividend",
  gift: "gift",
  sold: "sold",
} as const satisfies Partial<Record<StarterKey, string>>

/** The categories that the app starts with, by the names that the code knows them by. */
export type StarterCategory = keyof typeof spendingWords | keyof typeof incomeWords

const listed = <Key extends StarterCategory>(words: Readonly<Record<Key, string>>) =>
  (Object.keys(words) as Key[]).map((key) => ({ key, words: new Set(wordsOf(words[key])) }))
const lists = { out: listed(spendingWords), in: listed(incomeWords) }

export type FoundCategory =
  { of: "learned"; categoryId: string } | { of: "starter"; key: StarterCategory }

/** How a note is written down when it teaches its category. Empty when it has no words. */
export const learnedAs = (note: string): string => wordsOf(note).join(" ")

/**
 * The category that a note stands for, or null. Words that were learned from a correction, as
 * `learnedAs` writes them, win over the list, and the longest of them says most.
 */
export function categoryFor(
  note: string,
  kind: "out" | "in",
  learned: ReadonlyMap<string, string>,
): FoundCategory | null {
  const words = wordsOf(note)
  for (let length = words.length; length > 0; length--) {
    for (let start = 0; start + length <= words.length; start++) {
      const categoryId = learned.get(words.slice(start, start + length).join(" "))
      if (categoryId !== undefined) return { of: "learned", categoryId }
    }
  }
  const found = lists[kind].find((list) => words.some((word) => list.words.has(word)))
  return found === undefined ? null : { of: "starter", key: found.key }
}
