import { describe, expect, it } from "vitest"
import { behaviourOf, type BehaviourId } from "."

const all: readonly BehaviourId[] = ["spend", "aside", "card", "loan"]

describe("a behaviour", () => {
  it.each([
    ["spend", "have", false, true],
    ["aside", "have", false, false],
    ["card", "owe", true, false],
    ["loan", "owe", true, false],
  ] as const)("%s opens with what you %s", (id, opening, owes, mayCount) => {
    expect(behaviourOf(id)).toMatchObject({ id, opening, owes, mayCount })
  })

  it("asks for what only its own accounts have", () => {
    expect(all.map((id) => behaviourOf(id).fields)).toEqual([
      ["counts"],
      [],
      ["statementDay", "dueDay", "paidFromId", "billed", "limit"],
      ["rateBps", "payment", "paymentDay", "paidFromId"],
    ])
  })

  it("can change only between money to spend and money set aside", () => {
    const possible = all.flatMap((from) =>
      all.filter((to) => behaviourOf(from).canBecome(to)).map((to) => `${from} to ${to}`),
    )
    expect(possible).toEqual([
      "spend to spend",
      "spend to aside",
      "aside to spend",
      "aside to aside",
      "card to card",
      "loan to loan",
    ])
  })
})
