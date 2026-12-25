import { describe, expect, it } from "vitest"
import { categoryFor, learnedAs } from "./categories"

const starter = (note: string, kind: "out" | "in" = "out") => categoryFor(note, kind, new Map())

describe("categoryFor", () => {
  it.each([
    ["Lunch", "food"],
    ["bike rent", "house"],
    ["Metro to work", "travel"],
    ["water bill", "bills"],
    ["Vegetables", "groceries"],
    ["movie, with Meena", "fun"],
    ["gym", "subscriptions"],
    ["medicines", "health"],
    ["new shoes", "shopping"],
  ])("%s picks %s", (note, key) => {
    expect(starter(note)).toEqual({ of: "starter", key })
  })

  it.each(["business", "steam iron", "price tag", "Ravi", "", "250"])(
    "does not find a word inside another one, or in nothing: %s",
    (note) => {
      expect(starter(note)).toBeNull()
    },
  )

  it("has other words for income", () => {
    expect(starter("Salary for December", "in")).toEqual({ of: "starter", key: "salary" })
    expect(starter("birthday gift", "in")).toEqual({ of: "starter", key: "gift" })
    expect(starter("birthday gift")).toEqual({ of: "starter", key: "shopping" })
    expect(starter("lunch", "in")).toBeNull()
  })

  it("takes what was learned before the list", () => {
    const learned = new Map([
      ["lunch", "work"],
      ["lunch with meena", "family"],
    ])
    const learnedFor = (note: string) => categoryFor(note, "out", learned)
    expect(learnedFor("LUNCH!")).toEqual({ of: "learned", categoryId: "work" })
    expect(learnedFor("Team lunch")).toEqual({ of: "learned", categoryId: "work" })
    // The longer one says more.
    expect(learnedFor("Lunch with Meena")).toEqual({ of: "learned", categoryId: "family" })
    expect(learnedFor("lunches")).toBeNull()
  })

  it("finds a note again that was learned, whatever its signs and capitals", () => {
    const learned = new Map([[learnedAs("Chai, 2 cups!"), "food"]])
    expect(categoryFor("chai  cups", "out", learned)).toEqual({ of: "learned", categoryId: "food" })
  })

  it("learns words in any script", () => {
    const learned = new Map([[learnedAs("சாப்பாடு"), "food"]])
    expect(categoryFor("சாப்பாடு 2", "out", learned)).toEqual({ of: "learned", categoryId: "food" })
  })
})
