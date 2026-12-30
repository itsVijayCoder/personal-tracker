import { describe, expect, it } from "vitest"
import { moneyContracts, type StoredAccount } from "@/modules/money/domain"
import type { StoredItem } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  askedOf,
  type Draft,
  type DraftAction,
  draftForPlan,
  draftOf,
  draftToPayLoan,
  missing,
  reduceDraft,
  sendingOf,
  toEntry,
  withDebt,
} from "."

/* The bike is paid with ₹5,000 on the 5th, without interest. Ravi owes ₹7,000. */
const [bank, bike, ravi] = ["Main bank", "Bike loan", "Ravi"].map(idOf) as [string, string, string]
const loanRow = (name: string, change: Partial<StoredAccount> = {}) =>
  accountRow(name, { typeId: typeOf("Loan").id, position: 1, ...change })

async function owing(owed: number, today: DateKey, more: StoredItem[] = []) {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      ...[accountRow("Main bank"), loanRow("Bike loan"), loanRow("Laptop loan")],
      personRow("Ravi"),
    ],
    balanceChecks: [
      ...[checkRow("Main bank", 40_000_00), checkRow("Bike loan", -owed)],
      ...[checkRow("Laptop loan", -9_000_00), checkRow("Ravi", 7_000_00)],
    ],
    items: [
      itemRow("Bike loan payment", {
        ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: bike },
        ...{ seriesId: bike, rateBps: 0, amount: 5_000_00, startsOn: "2027-01-05" },
      }),
      ...more,
    ],
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
  })
  app.clock.today = today
  const holds = async () => {
    const [one, other, friend] = [
      await app.account("Main bank"),
      await app.account("Bike loan"),
      (await app.lists()).people.find(({ id }) => id === ravi),
    ]
    return { bank: one.balance, bike: other.balance, ravi: friend?.balance }
  }
  const figures = async () => ({ lists: await app.lists(), snapshot: await app.snapshot() })
  /** The screen as it is once some things were done on it. */
  const shown = async (draft: Draft, ...actions: DraftAction[]) => {
    const now = await figures()
    const filled = (one: Draft) => withDebt(one, now)
    return actions.reduce(
      (one, action) => filled(reduceDraft(one, action, now.lists)),
      filled(draft),
    )
  }
  const pay = async () =>
    draftToPayLoan(await app.account("Bike loan"), bank, { id: idOf("pays"), today })
  const save = async (draft: Draft) => {
    const { lists, snapshot } = await figures()
    expect(missing(draft, lists, today)).toBeNull()
    const sent = sendingOf(draft, lists, snapshot)
    if (sent.as === "settle") return app.settle(sent.input)
    if (sent.as !== "entry") throw new Error(sent.as)
    // As it comes in at the route.
    return app.saveEntry(moneyContracts.saveEntry.input.parse(sent.input))
  }
  return { app, holds, figures, shown, pay, save }
}

describe("Pay on the page of a loan", () => {
  it("fills in what is paid each month, and at the end only what is owed", async () => {
    const before = await owing(9_000_00, "2027-01-05")
    expect(toEntry(await before.shown(await before.pay()))).toMatchObject({ amount: 5_000_00 })

    const { holds, pay, save, shown } = await owing(1_000_00, "2027-01-05")
    const draft = await shown(await pay())
    expect(toEntry(draft)).toMatchObject({ amount: 1_000_00, fills: bike })
    await save(draft)
    expect(await holds()).toMatchObject({ bank: 39_000_00, bike: 0 })
  })

  it("is an amount like any other once it goes to another loan or is typed", async () => {
    const { pay, shown } = await owing(1_000_00, "2027-01-05")
    const other = await shown(await pay(), { do: "to", accountId: idOf("Laptop loan") })
    expect(toEntry(other).fills).toBeUndefined()
    const typed = await shown(await pay(), { do: "key", key: "7", afresh: true })
    expect(toEntry(typed)).toMatchObject({ amount: 7_00 })
    expect(toEntry(typed).fills).toBeUndefined()
  })

  it("can be less than anybody may type, and stays so when only its note changes", async () => {
    const { app, figures, holds, pay, save, shown } = await owing(50, "2027-01-05")
    await save(await shown(await pay()))
    expect(await holds()).toMatchObject({ bike: 0 })
    const { entry: stored } = await app.entry({ id: idOf("pays") })
    if (stored === null) throw new Error("no entry")
    const { lists } = await figures()
    const noted = reduceDraft(draftOf(stored), { do: "note", note: "The last one" }, lists)
    await save(noted)
    expect(await holds()).toMatchObject({ bike: 0 })
    // Another amount is typed, by whatever way it comes.
    const less = reduceDraft(noted, { do: "key", key: "0", afresh: true }, lists)
    expect(missing(less, lists, "2027-01-05")).toBe("Enter an amount")
    await expect(app.saveEntry({ ...toEntry(noted), version: 2, amount: 30 })).rejects.toThrow(
      "Use ₹1 or more.",
    )
  })

  it("is an amount like any other when it is planned, as less than ₹1 cannot be", async () => {
    const { figures, pay, save, shown } = await owing(50, "2027-01-04")
    const { lists } = await figures()
    const draft = await shown(await pay())
    for (const action of [
      { do: "date", date: "2027-01-05" },
      { do: "repeat", repeat: { unit: "month", every: 1 } },
    ] as const) {
      const planned = await shown(draft, action)
      expect(missing(planned, lists, "2027-01-04")).toBe("Use ₹1 or more")
    }
    await save(draft)
  })

  it("asks whether it is the payment that the app took as made, and is that amount then", async () => {
    // ₹5,000 of ₹9,500 were taken as paid on the 5th, so ₹4,500 are left on the 6th.
    const { app, figures, holds, pay, save, shown } = await owing(9_500_00, "2027-01-06")
    await app.assumeBills()
    expect(await holds()).toMatchObject({ bank: 35_000_00, bike: -4_500_00 })
    const draft = await shown(await pay())
    expect(toEntry(draft)).toMatchObject({ amount: 4_500_00 })
    const { isAsking, offers } = askedOf(draft, (await figures()).snapshot)
    expect(isAsking).toBe(true)
    const [offer] = offers
    if (offer === undefined) throw new Error("nothing asked")

    const answer = (is: boolean) => ({ do: "pays", match: offer.match, is }) as const
    const yes = await shown(draft, answer(true))
    expect(toEntry(yes)).toMatchObject({ amount: 5_000_00 })
    expect(toEntry(await shown(yes, answer(false)))).toMatchObject({ amount: 4_500_00 })
    await save(yes)
    expect(await holds()).toMatchObject({ bank: 35_000_00, bike: -4_500_00 })
  })

  it("clears it where that payment was another one", async () => {
    const { app, figures, holds, pay, save, shown } = await owing(9_500_00, "2027-01-06")
    await app.assumeBills()
    const draft = await shown(await pay())
    const [offer] = askedOf(draft, (await figures()).snapshot).offers
    if (offer === undefined) throw new Error("nothing asked")
    await save(await shown(draft, { do: "pays", match: offer.match, is: false }))
    expect(await holds()).toMatchObject({ bank: 30_500_00, bike: 0 })
  })
})

describe("what somebody else pays into a loan", () => {
  const plan = itemRow("Ravi pays the bike", {
    ...{ entryKind: "move", label: "move", accountId: ravi, toAccountId: bike, since: 1 },
    ...{ amount: 7_000_00, rule: { repeats: "once" }, startsOn: "2027-01-05" },
  })

  it("is not its payment, however alike the two are", async () => {
    // ₹5,000 are owed, and the bank would pay the same today.
    const { figures, holds, save, shown } = await owing(5_000_00, "2027-01-05", [plan])
    const { snapshot } = await figures()
    const item = snapshot.items.find((one) => one.item.id === plan.id)?.item
    if (item === undefined) throw new Error("no plan")
    const draft = await shown(draftForPlan(item, { id: idOf("pays"), today: "2027-01-05" }))
    expect(toEntry(draft)).toMatchObject({ amount: 5_000_00, fills: plan.id })
    expect(askedOf(draft, snapshot)).toMatchObject({ offers: [], isAsking: false, match: null })
    await save(draft)
    expect(await holds()).toEqual({ bank: 40_000_00, bike: 0, ravi: 2_000_00 })
  })

  it("is nothing else that they pay at that time, once it is said to be the plan", async () => {
    const back = { ...plan, toAccountId: bank, amount: 1_000_00 }
    const monthly = itemRow("Ravi for the flat", {
      ...{ entryKind: "move", label: "move", accountId: ravi, toAccountId: bank },
      ...{ amount: 1_000_00, startsOn: "2027-01-05" },
    })
    const { app, figures, shown, save, holds } = await owing(9_000_00, "2027-01-05", [
      ...[back, monthly],
    ])
    const { snapshot } = await figures()
    const item = snapshot.items.find((one) => one.item.id === back.id)?.item
    if (item === undefined) throw new Error("no plan")
    const draft = await shown(draftForPlan(item, { id: idOf("pays"), today: "2027-01-05" }))
    // Without a word of the plan it may be either.
    await expect(app.saveEntry({ ...toEntry(draft), fills: undefined })).rejects.toThrow(
      "This may be Ravi for the flat. Say whether it is.",
    )
    await save(draft)
    expect(await holds()).toMatchObject({ bank: 41_000_00, ravi: 6_000_00 })
  })
})
