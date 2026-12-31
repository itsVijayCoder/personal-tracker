import { beforeAll, describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { saveItemInput } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  type Draft,
  type DraftAction,
  isForSubscription,
  isPlanned,
  keypadOf,
  missing,
  newDraft,
  reduceDraft,
  toItem,
} from "."

const today = "2026-12-25"
const names = ["Main bank", "Everyday card", "Ravi", "Bike loan", "Car loan"]
const [bank, card, ravi, loan, otherLoan] = names.map(idOf) as [
  string,
  string,
  string,
  string,
  string,
]
const ofLoans = { typeId: typeOf("Loan").id }
const music = categoryRow("Music", { parentId: categoryOf("Subscriptions").id })

let lists: MoneyLists
beforeAll(async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      ...[accountRow("Main bank"), cardRow("Everyday card"), personRow("Ravi")],
      ...[accountRow("Bike loan", ofLoans), accountRow("Car loan", ofLoans)],
    ],
    balanceChecks: names.map((name) => checkRow(name, 0)),
    categories: [...startCategories, music],
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
  })
  lists = await app.lists()
})

const act = (draft: Draft, ...actions: DraftAction[]) =>
  actions.reduce((now, action) => reduceDraft(now, action, lists), draft)
/** ₹22,000 for the house from the main bank, today, unless told otherwise. */
const draft = (mode: Draft["mode"] = "out", ...actions: DraftAction[]) => {
  const started = newDraft({ id: idOf("new"), mode, today }, lists)
  const name = mode === "in" ? "Salary" : "House"
  const filled = {
    ...started,
    keypad: keypadOf(22_000_00),
    categoryId: mode === "move" ? null : categoryOf(name).id,
  }
  return act(filled, ...actions)
}
const every = (unit: "week" | "month" | "year", times = 1): DraftAction => ({
  do: "repeat",
  repeat: { unit, every: times },
})
const on = (date: DateKey): DraftAction => ({ do: "date", date })
const pick = (categoryId: string): DraftAction => ({ do: "category", categoryId })
const forSubscription = pick(categoryOf("Subscriptions").id)

describe("what is planned", () => {
  it("is what repeats or is on a day to come, and nothing else", () => {
    expect(isPlanned(draft(), today)).toBe(false)
    expect(isPlanned(draft("out", on("2026-12-20")), today)).toBe(false)
    expect(isPlanned(draft("out", on("2026-12-26")), today)).toBe(true)
    expect(isPlanned(draft("out", every("month")), today)).toBe(true)
  })

  it("repeats no more once it becomes of another kind", () => {
    expect(act(draft("out", every("month")), { do: "mode", mode: "in" }).repeat).toBeNull()
  })
})

describe("something that repeats from today on", () => {
  it("is today's entry, and a bill from the next date", () => {
    const sent = toItem(
      draft("out", every("month"), { do: "note", note: "Rent for the flat" }),
      lists,
      today,
    )
    expect(sent).toMatchObject({
      id: idOf("new"),
      version: 0,
      entryKind: "out",
      label: "bill",
      name: "Rent for the flat",
      amount: 22_000_00,
      accountId: bank,
      rule: { repeats: "month", every: 1, day: 25 },
      startsOn: "2027-01-25",
      trialEnds: null,
      entry: { id: idOf("new"), version: 0, kind: "out", date: today, amount: 22_000_00 },
    })
    expect(saveItemInput.safeParse(sent).success).toBe(true)
  })

  it.each<[DateKey, DraftAction, object, DateKey]>([
    ["2027-01-31", every("month"), { repeats: "month", every: 1, day: 31 }, "2027-02-28"],
    ["2027-01-31", every("month", 3), { repeats: "month", every: 3, day: 31 }, "2027-04-30"],
    ["2028-02-29", every("year"), { repeats: "year", every: 1, day: 29 }, "2029-02-28"],
    ["2026-12-25", every("week", 2), { repeats: "week", every: 2 }, "2027-01-08"],
  ])("on %s starts again on its next day", (date, repeat, rule, next) => {
    const one = draft("out", on(date), repeat)
    expect(toItem(one, lists, date)).toMatchObject({ rule, startsOn: next, entry: { date } })
  })

  it("goes on from today when it was dated back a long way", () => {
    const old = draft("out", on("2026-09-10"), every("month"))
    expect(toItem(old, lists, today)).toMatchObject({
      startsOn: "2027-01-10",
      entry: { date: "2026-09-10" },
    })
    const due = draft("out", on("2026-11-25"), every("month"))
    expect(toItem(due, lists, today).startsOn).toBe(today)
  })
})

describe("something with a date ahead", () => {
  it("is no entry yet, and happens once", () => {
    const sent = toItem(draft("out", on("2027-01-03")), lists, today)
    expect(sent).toMatchObject({ rule: { repeats: "once" }, startsOn: "2027-01-03", name: "House" })
    expect(sent.entry).toBeUndefined()
    expect(saveItemInput.safeParse(sent).success).toBe(true)
  })

  it("can repeat from that day on", () => {
    expect(toItem(draft("out", on("2027-01-31"), every("month")), lists, today)).toMatchObject({
      rule: { repeats: "month", every: 1, day: 31 },
      startsOn: "2027-01-31",
    })
  })
})

describe("what it is called", () => {
  it.each<[string, () => Draft, object]>([
    ["income", () => draft("in", every("month")), { entryKind: "in", label: "income" }],
    [
      "a transfer",
      () => draft("move", { do: "to", accountId: card }, every("month")),
      { entryKind: "move", label: "move", toAccountId: card, name: "Everyday card bill paid" },
    ],
    [
      "a subscription",
      () => draft("out", forSubscription, every("month")),
      { entryKind: "out", label: "subscription", tracksUse: true },
    ],
    [
      "one in a smaller category",
      () => draft("out", pick(music.id), every("year")),
      { label: "subscription", name: "Music" },
    ],
    [
      "one that happens once",
      () => draft("out", forSubscription, on("2027-01-03")),
      { label: "bill", tracksUse: false },
    ],
    [
      "what somebody pays back",
      () =>
        draft("out", forSubscription, every("month"), { do: "payer", payer: { personId: ravi } }),
      { entryKind: "move", label: "move", toAccountId: ravi, name: "Subscriptions" },
    ],
  ])("%s", (_, make, item) => {
    expect(toItem(make(), lists, today)).toMatchObject(item)
  })

  it("is no longer than a name can be", () => {
    const note =
      "A very long note about something that nobody would ever call by all of these words"
    const { name } = toItem(draft("out", on("2027-01-03"), { do: "note", note }), lists, today)
    expect(name).toBe("A very long note about something that no")
  })
})

describe("a subscription", () => {
  const subscription = (...actions: DraftAction[]) =>
    draft("out", forSubscription, every("month"), ...actions)
  const link = (text: string): DraftAction => ({ do: "cancelUrl", text })

  it("is only what is in its category and repeats", () => {
    expect(isForSubscription(subscription(), lists)).toBe(true)
    expect(isForSubscription(subscription({ do: "repeat", repeat: null }), lists)).toBe(false)
    expect(isForSubscription(draft("out", every("month")), lists)).toBe(false)
  })

  it("is known by its category, whatever icon and name somebody gives that", () => {
    const own = categoryOf("Subscriptions").id
    const changed = lists.categories.map((one) =>
      one.id === own ? { ...one, icon: "food" as const, name: "Clubs" } : one,
    )
    expect(isForSubscription(subscription(), { categories: changed })).toBe(true)
    expect(isForSubscription(subscription(pick(music.id)), { categories: changed })).toBe(true)
  })

  it("in a trial is not followed by something on the day when that ends", () => {
    const trial = subscription({ do: "trial", is: true, today })
    expect(act(trial, { do: "next", id: idOf("next"), today }).date).toBe(today)
  })

  it("in a trial is paid for the first time when that ends, a month from now if nobody says", () => {
    const trial = subscription({ do: "trial", is: true, today })
    expect(trial.date).toBe("2027-01-25")
    const sent = toItem(act(trial, on("2027-01-09")), lists, today)
    expect(sent).toMatchObject({ trialEnds: "2027-01-09", startsOn: "2027-01-09" })
    expect(sent.entry).toBeUndefined()
  })

  it("asks when the trial ends if its day has come", () => {
    const over = subscription({ do: "trial", is: true, today }, on(today))
    expect(missing(over, lists, today)).toBe("Choose when the trial ends")
    expect(missing(act(over, { do: "trial", is: false, today }), lists, today)).toBeNull()
  })

  it("has a link to cancel it, which must be https", () => {
    const at = "https://example.com/cancel"
    expect(toItem(subscription(link(` ${at} `)), lists, today).cancelUrl).toBe(at)
    expect(toItem(subscription(link("  ")), lists, today).cancelUrl).toBeNull()
    for (const wrong of ["http://example.com", "example.com", "javascript:alert(1)"]) {
      expect(missing(subscription(link(wrong)), lists, today)).toBe("Check the link")
    }
  })

  it("forgets both when it is something else after all", () => {
    const other = subscription(
      { do: "trial", is: true, today },
      link("http://x"),
      pick(categoryOf("House").id),
    )
    expect(missing(other, lists, today)).toBeNull()
    expect(toItem(other, lists, today)).toMatchObject({ trialEnds: null, cancelUrl: null })
  })
})

describe("a day to come", () => {
  it("is none for a refund, which nobody can plan", () => {
    const refund = draft("back", on("2026-12-26"))
    expect(missing({ ...refund, categoryId: categoryOf("House").id }, lists, today)).toBe(
      "Choose a day that has come",
    )
  })

  it("is none between two loans, which cannot repeat either", () => {
    const move = (accountId: string, toAccountId: string, ...actions: DraftAction[]) =>
      missing({ ...draft("move", ...actions), accountId, toAccountId }, lists, today)
    for (const planned of [on("2026-12-26"), every("month")]) {
      expect(move(loan, otherLoan, planned)).toBe("Record this on the day it moves")
      for (const [from, to] of [
        [loan, bank],
        [loan, card],
        [loan, ravi],
        [bank, loan],
      ] as const)
        expect(move(from, to, planned)).toBeNull()
    }
    for (const day of [on(today), on("2026-12-20")]) expect(move(loan, otherLoan, day)).toBeNull()
  })
})
