import { describe, expect, it } from "vitest"
import { moneyContracts, type StoredAccount } from "@/modules/money/domain"
import type { StoredItem } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  checkRow,
  formOf,
  idOf,
  itemRow,
  personRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { checkFor } from "../../../../tests/helpers/check-balance"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  askedOf,
  type Draft,
  type DraftAction,
  draftForPlan,
  draftOf,
  draftToMove,
  draftToPayLoan,
  draftToSettle,
  missing,
  reduceDraft,
  sendingOf,
  toEntry,
  withDebt,
} from "."

/* The bike is paid with ₹5,000 on the 5th, without interest. Ravi owes ₹7,000. */
const [bank, bike, ravi] = ["Main bank", "Bike loan", "Ravi"].map(idOf) as [string, string, string]
const monthly = idOf("Bike loan payment")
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
  /** Saved on another device while the screen is open. */
  const elsewhere = async (amount: number, date: DateKey, way: "pays" | "borrows" = "pays") => {
    const [accountId, toAccountId] = way === "pays" ? [bank, bike] : [bike, bank]
    return app.saveEntry({
      ...{ id: idOf(`${way} ${amount}`), version: 0, kind: "move", accountId, toAccountId },
      ...{ amount, date, note: "", categoryId: null, beforeCheck: false, toBeforeCheck: false },
      notFor: [monthly],
    })
  }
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
  /** The screen that a card opens for a date of the payment, or of something else planned. */
  const settle = async (due: DateKey, amount: number, id = monthly) => {
    const { snapshot } = await figures()
    const item = snapshot.items.find((one) => one.item.id === id)?.item
    if (item === undefined) throw new Error("no payment")
    return draftToSettle(item, { id: idOf("pays"), due, date: today, amount }, snapshot)
  }
  return { app, holds, elsewhere, figures, shown, pay, save, settle }
}
const old = "Something else is open by now. Look at the amount and save it again."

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

describe("an amount that the app filled in for a loan", () => {
  const [day, dayAfter] = ["2027-01-04", "2027-01-06"] as const
  const amountOf = (draft: Draft) => toEntry(draft).amount
  const from = (accountId: string): DraftAction => ({ do: "account", accountId })
  const to = (accountId: string): DraftAction => ({ do: "to", accountId })

  it("A54: is what is owed by now, on the screen and on the server", async () => {
    const { elsewhere, holds, pay, save, shown } = await owing(9_000_00, day)
    const draft = await shown(await pay())
    expect(amountOf(draft)).toBe(5_000_00)
    const { changeId } = await elsewhere(8_000_00, day)
    await expect(save(draft)).rejects.toThrow(old)
    const now = await shown(draft)
    expect(amountOf(now)).toBe(1_000_00)
    // The screen knows less again, once that is taken back.
    const { app, ...again } = await owing(9_000_00, day)
    expect(changeId).not.toBeNull()
    const gone = await again.elsewhere(8_000_00, day)
    const last = await again.shown(await again.pay())
    await app.undo(gone)
    await expect(again.save(last)).rejects.toThrow(old)
    expect(amountOf(await again.shown(last))).toBe(5_000_00)
    await save(now)
    expect(await holds()).toMatchObject({ bank: 31_000_00, bike: 0 })
  })

  it("A54: is what was owed on the day of the payment, whatever was borrowed since", async () => {
    const { elsewhere, holds, pay, save, shown } = await owing(3_000_00, day)
    await elsewhere(6_000_00, "2027-01-03", "borrows")
    const draft = await shown(await pay())
    expect(amountOf(draft)).toBe(5_000_00)
    const earlier = await shown(draft, { do: "date", date: "2027-01-02" })
    expect(amountOf(earlier)).toBe(3_000_00)
    await save(earlier)
    expect(await holds()).toMatchObject({ bank: 43_000_00, bike: -6_000_00 })
  })

  const roundabout: [string, DraftAction[]][] = [
    ["from somebody else and back", [from(ravi), from(bank)]],
    ["from somebody else", [from(ravi)]],
    ["to another loan and back", [to(idOf("Laptop loan")), to(bike)]],
    ["the other way round and back", [{ do: "swap" }, { do: "swap" }]],
    [
      "as an expense and back",
      [{ do: "mode", mode: "out" }, { do: "mode", mode: "move" }, to(bike)],
    ],
  ]
  it.each(roundabout)("A54: is still not typed once it was %s", async (_, actions) => {
    for (const opens of ["Pay", "the date"]) {
      const { elsewhere, holds, pay, save, settle, shown } = await owing(9_000_00, "2027-01-05")
      const opened = opens === "Pay" ? await pay() : await settle("2027-01-05", 5_000_00)
      const draft = await shown(opened, ...actions)
      expect(amountOf(draft)).toBe(5_000_00)
      await elsewhere(8_000_00, "2027-01-05")
      await expect(save(draft)).rejects.toThrow(old)
      const now = await shown(draft)
      expect(amountOf(now)).toBe(1_000_00)
      await save(now)
      expect(await holds()).toMatchObject({ bike: 0 })
    }
  })

  it("A54: is still not typed once it is said to be another payment than that of the date", async () => {
    const { elsewhere, figures, holds, save, settle, shown } = await owing(9_000_00, "2027-01-05")
    const draft = await shown(await settle("2027-01-05", 5_000_00))
    const [offer] = askedOf(draft, (await figures()).snapshot).offers
    if (offer === undefined) throw new Error("nothing asked")
    const no = await shown(draft, { do: "pays", match: offer.match, is: false })
    await elsewhere(8_000_00, "2027-01-05")
    await expect(save(no)).rejects.toThrow(old)
    const now = await shown(no)
    expect(amountOf(now)).toBe(1_000_00)
    await save(now)
    expect(await holds()).toMatchObject({ bike: 0 })
  })

  it.each(["said to be another one", "paid by somebody else"])(
    "A54: is still not typed where it was planned besides the payment, once it is %s",
    async (what) => {
      const extra = itemRow("Something extra", {
        ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: bike },
        ...{ seriesId: idOf("extra"), amount: 6_000_00, startsOn: "2027-01-04" },
        rule: { repeats: "once" },
      })
      const { app, ...on } = await owing(9_000_00, "2027-01-04", [extra])
      const opened = await on.settle("2027-01-04", 6_000_00, extra.id)
      const draft = await on.shown(
        opened,
        ...(what === "paid by somebody else" ? [from(ravi)] : []),
      )
      const no = async (one: Draft): Promise<Draft> => {
        const { snapshot } = await on.figures()
        const asked = askedOf(one, snapshot).offers.find(({ answer }) => answer !== "no")
        if (asked === undefined) return one
        return no(await on.shown(one, { do: "pays", match: asked.match, is: false }))
      }
      const said = await no(draft)
      expect(amountOf(said)).toBe(6_000_00)
      await app.saveEntry({
        ...{ id: idOf("elsewhere"), version: 0, kind: "move", accountId: bank, toAccountId: bike },
        ...{ amount: 8_000_00, date: "2027-01-04", note: "", categoryId: null },
        ...{ beforeCheck: false, toBeforeCheck: false, notFor: [monthly, extra.id] },
      })
      await expect(on.save(said)).rejects.toThrow(old)
      const now = await on.shown(said)
      expect(amountOf(now)).toBe(1_000_00)
      await on.save(now)
      expect(await on.holds()).toMatchObject({ bike: 0 })
    },
  )

  it("A54: can be the payment after all, where it was planned besides that", async () => {
    const extra = itemRow("Something extra", {
      ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: bike },
      ...{ seriesId: idOf("extra"), amount: 6_000_00, startsOn: "2027-01-04" },
      rule: { repeats: "once" },
    })
    const { app, figures, holds, save, settle, shown } = await owing(9_000_00, "2027-01-04", [
      extra,
    ])
    const opened = await shown(await settle("2027-01-04", 6_000_00, extra.id))
    const next = async (one: Draft) => {
      const [offer] = askedOf(one, (await figures()).snapshot).offers.slice(-1)
      if (offer === undefined) throw new Error("nothing asked")
      return offer.match
    }
    const no = await shown(opened, { do: "pays", match: await next(opened), is: false })
    const match = await next(no)
    expect(match.id).toBe(monthly)
    const yes = await shown(no, { do: "pays", match, is: true })
    expect(amountOf(yes)).toBe(6_000_00)
    await save(yes)
    expect(await holds()).toMatchObject({ bike: -3_000_00 })
    expect(await app.rows("transactions")).toMatchObject([{ itemId: monthly, amount: 6_000_00 }])
  })

  it("A54: is worked out by one rule for somebody else, also once the date was settled", async () => {
    const { app, elsewhere, holds, save, settle, shown } = await owing(9_000_00, "2027-01-05")
    const draft = await shown(await settle("2027-01-05", 5_000_00), from(ravi))
    expect(amountOf(draft)).toBe(5_000_00)
    await elsewhere(6_000_00, "2027-01-05")
    await app.settle({ itemId: monthly, date: "2027-01-05", result: "skipped" })
    await expect(save(draft)).rejects.toThrow(old)
    const now = await shown(draft)
    expect(amountOf(now)).toBe(3_000_00)
    await save(now)
    expect(await holds()).toMatchObject({ bike: 0 })
  })

  it("is nothing once what was planned besides goes to another loan", async () => {
    const extra = itemRow("Something extra", {
      ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: bike },
      ...{ seriesId: idOf("extra"), amount: 6_000_00, startsOn: "2027-01-04" },
      rule: { repeats: "once" },
    })
    const { app, figures, save, settle, shown } = await owing(9_000_00, "2027-01-04", [extra])
    const draft = await shown(await settle("2027-01-04", 6_000_00, extra.id))
    const { lists, snapshot } = await figures()
    const sent = sendingOf(draft, lists, snapshot)
    if (sent.as !== "settle") throw new Error(sent.as)
    const bySomebody = await shown(draft, from(ravi))
    await app.saveItem({ ...formOf(extra, extra.startsOn), toAccountId: idOf("Laptop loan") })
    await expect(app.settle(sent.input)).rejects.toThrow(old)
    await expect(save(bySomebody)).rejects.toThrow(old)
    const now = await figures()
    expect(askedOf(await shown(draft), now.snapshot)).toMatchObject({
      ...{ offers: [], match: null, answered: "gone" },
    })
    expect(missing(await shown(bySomebody), now.lists, "2027-01-04")).toBe("Enter an amount")
  })

  it("N38: is nothing once a date is moved ahead and the loan was cleared", async () => {
    const { app, elsewhere, figures, settle, shown } = await owing(5_000_00, "2027-01-05")
    const ahead = await shown(await settle("2027-01-05", 5_000_00), {
      ...{ do: "date", date: "2027-01-07" },
    })
    expect(amountOf(ahead)).toBe(5_000_00)
    await elsewhere(5_000_00, "2027-01-05")
    const before = await figures()
    const sent = sendingOf(ahead, before.lists, before.snapshot)
    if (sent.as !== "plan") throw new Error(sent.as)
    await expect(app.saveItem(sent.input)).rejects.toThrow(old)
    expect(missing(await shown(ahead), before.lists, "2027-01-05")).toBe("Enter an amount")
  })

  it("N39: is what the loan can take where something extra is moved ahead", async () => {
    const extra = itemRow("Something extra", {
      ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: bike },
      ...{ seriesId: idOf("extra"), amount: 6_000_00, startsOn: "2027-01-04" },
      rule: { repeats: "once" },
    })
    const { app, elsewhere, figures, settle, shown } = await owing(3_000_00, "2027-01-04", [extra])
    const ahead = { do: "date", date: "2027-01-07" } as const
    const draft = await shown(await settle("2027-01-04", 6_000_00, extra.id), ahead)
    expect(amountOf(draft)).toBe(3_000_00)
    await elsewhere(2_000_00, "2027-01-04")
    const { lists, snapshot } = await figures()
    const sent = sendingOf(draft, lists, snapshot)
    if (sent.as !== "plan") throw new Error(sent.as)
    await expect(app.saveItem(sent.input)).rejects.toThrow(old)
    const now = await shown(draft)
    expect(amountOf(now)).toBe(1_000_00)
    const again = sendingOf(now, lists, snapshot)
    if (again.as !== "plan") throw new Error(again.as)
    await app.saveItem(again.input)
    expect((await app.rows("items")).some(({ amount }) => amount === 1_000_00)).toBe(true)
  })

  it("N38: can be less than ₹1 where somebody else pays what was planned besides", async () => {
    const extra = itemRow("Something extra", {
      ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: bike },
      ...{ seriesId: idOf("extra"), amount: 6_000_00, startsOn: "2027-01-04" },
      rule: { repeats: "once" },
    })
    const { holds, save, settle, shown } = await owing(50, "2027-01-04", [extra])
    const draft = await shown(await settle("2027-01-04", 6_000_00, extra.id), from(ravi))
    expect(amountOf(draft)).toBe(50)
    await save(draft)
    expect(await holds()).toMatchObject({ bike: 0 })
  })

  it("asks nothing where the screen was opened for the very date that the app took as paid", async () => {
    const { app, figures, holds, save, settle, shown } = await owing(9_000_00, dayAfter)
    await app.assumeBills()
    const draft = await shown(await settle("2027-01-05", 5_000_00))
    expect(askedOf(draft, (await figures()).snapshot)).toMatchObject({
      ...{ isAsking: false, match: { id: monthly } },
    })
    await save(draft)
    expect(await holds()).toMatchObject({ bank: 35_000_00, bike: -4_000_00 })
  })

  it("grows no more than a month's payment when more is borrowed", async () => {
    const { elsewhere, holds, pay, save, shown } = await owing(1_000_00, day)
    const draft = await shown(await pay())
    await elsewhere(7_000_00, day, "borrows")
    await expect(save(draft)).rejects.toThrow(old)
    await save(await shown(draft))
    expect(await holds()).toMatchObject({ bank: 42_000_00, bike: -3_000_00 })
  })

  it("is stored once when it is sent twice", async () => {
    const { app, figures, holds, pay, shown } = await owing(1_000_00, day)
    const { lists, snapshot } = await figures()
    const { input } = sendingOf(await shown(await pay()), lists, snapshot)
    const sent = moneyContracts.saveEntry.input.parse(input)
    await app.saveEntry(sent)
    expect((await app.saveEntry(sent)).changeId).toBeNull()
    expect(await holds()).toMatchObject({ bank: 39_000_00, bike: 0 })
  })

  it("leaves an amount that somebody typed as it is, however little is owed", async () => {
    const { elsewhere, holds, pay, save, shown } = await owing(9_000_00, day)
    const typed = await shown(await pay(), { do: "key", key: "7", afresh: true })
    const zero = { do: "key", key: "0" } as const
    const more = await shown(typed, zero, zero)
    await elsewhere(8_999_00, day)
    await save(await shown(more))
    expect(await holds()).toMatchObject({ bank: 30_301_00, bike: 699_00 })
  })

  it("A60: is what the app took as paid, where that was less than each month", async () => {
    // ₹1,000 were left on the 5th. ₹9,000 were borrowed after that.
    const { app, elsewhere, figures, holds, pay, save, shown } = await owing(1_000_00, dayAfter)
    await app.assumeBills()
    expect(await holds()).toMatchObject({ bank: 39_000_00, bike: 0 })
    await elsewhere(9_000_00, dayAfter, "borrows")
    const draft = await shown(await pay())
    const { snapshot } = await figures()
    const [offer] = askedOf(draft, snapshot).offers
    if (offer === undefined) throw new Error("nothing asked")
    expect(offer).toMatchObject({ match: { amount: 1_000_00 }, answer: null })
    const yes = await shown(draft, { do: "pays", match: offer.match, is: true })
    expect(amountOf(yes)).toBe(1_000_00)
    await save(yes)
    expect(await holds()).toMatchObject({ bank: 48_000_00, bike: -9_000_00 })
  })

  it("A60: is no more than was owed on an earlier day, also where the app took it", async () => {
    // The app took ₹5,000 of ₹9,000 on the 5th. ₹7,000 of them were borrowed on the 3rd.
    const { app, elsewhere, figures, holds, pay, save, shown } = await owing(2_000_00, dayAfter)
    await elsewhere(7_000_00, "2027-01-03", "borrows")
    await app.assumeBills()
    const draft = await shown(await pay())
    const [offer] = askedOf(draft, (await figures()).snapshot).offers
    if (offer === undefined) throw new Error("nothing asked")
    const yes = await shown(draft, { do: "pays", match: offer.match, is: true })
    expect(amountOf(yes)).toBe(5_000_00)
    const earlier = await shown(yes, { do: "date", date: "2027-01-02" })
    expect(amountOf(earlier)).toBe(2_000_00)
    await save(earlier)
    expect(await holds()).toMatchObject({ bank: 45_000_00, bike: -7_000_00 })
  })

  it("N35: is open with a yes to whether a check at nothing had it already", async () => {
    const { app, figures, holds, save, settle, shown } = await owing(5_000_00, "2027-01-05")
    const draft = await shown(await settle("2027-01-05", 5_000_00))
    // Nothing is owed on it any more, though the bank has not paid yet.
    const checked = { accountId: bike, amount: 0 }
    const said = { answers: { "Bike loan payment": false } }
    await app.checkBalance(checkFor((await figures()).snapshot, checked, said))
    expect(await holds()).toMatchObject({ bank: 40_000_00, bike: 0 })
    const no = await shown(draft)
    expect(askedOf(no, (await figures()).snapshot)).toMatchObject({ answered: "cleared" })
    const yes = await shown(draft, { do: "beforeCheck", side: "to", is: true })
    const { answered, match } = askedOf(yes, (await figures()).snapshot)
    expect({ answered, amount: match?.amount }).toEqual({ answered: null, amount: 5_000_00 })
    await save(yes)
    expect(await holds()).toMatchObject({ bank: 35_000_00, bike: 0 })
  })

  it("N36: still asks about what the app took, once the day is one with nothing left", async () => {
    // ₹1,000 were left on the 5th and taken. ₹9,000 were borrowed on the 6th.
    const { app, elsewhere, figures, holds, pay, save, shown } = await owing(1_000_00, dayAfter)
    await app.assumeBills()
    await elsewhere(9_000_00, dayAfter, "borrows")
    const draft = await shown(await pay(), { do: "date", date: "2027-01-05" })
    expect(amountOf(draft)).toBe(1_000_00)
    const { isAsking, offers } = askedOf(draft, (await figures()).snapshot)
    expect(isAsking).toBe(true)
    const [offer] = offers
    if (offer === undefined) throw new Error("nothing asked")
    // As another one, it would find nothing to pay on that day.
    const no = await shown(draft, { do: "pays", match: offer.match, is: false })
    expect(missing(no, (await figures()).lists, dayAfter)).toBe("Enter an amount")
    await save(await shown(draft, { do: "pays", match: offer.match, is: true }))
    expect(await holds()).toMatchObject({ bank: 48_000_00, bike: -9_000_00 })
  })

  it("N37: is the whole payment on a day before the last check of the loan", async () => {
    const { app, figures, holds, save, settle, shown } = await owing(9_000_00, "2027-01-05")
    app.clock.today = dayAfter
    const checked = { accountId: bike, amount: -500_00 }
    const said = { answers: { "Bike loan payment": false } }
    await app.checkBalance(checkFor((await figures()).snapshot, checked, said))
    const draft = await shown(await settle("2027-01-05", 5_000_00), {
      ...{ do: "date", date: "2027-01-05" },
    })
    expect(amountOf(draft)).toBe(5_000_00)
    await save(draft)
    expect(await holds()).toMatchObject({ bank: 35_000_00, bike: -500_00 })
  })
})

it("A61: what an account is short of can be moved, however little that is", async () => {
  const { holds, save, shown } = await owing(9_000_00, "2027-01-04")
  const about = { id: idOf("pays"), today: "2027-01-04" } as const
  const draft = await shown(draftToMove({ fromId: bike, toId: bank, amount: 50 }, about))
  await save(draft)
  expect(await holds()).toMatchObject({ bank: 40_000_50 })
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

  it.each([
    ["comes from the bank", { accountId: bank }],
    ["repeats", { rule: { repeats: "week", every: 1 } }],
    ["comes from the bank and repeats", { accountId: bank, rule: { repeats: "week", every: 1 } }],
  ] as const)("A64: is no plan of theirs any more once it %s", async (_, change) => {
    const { app, figures, holds, shown } = await owing(9_000_00, "2027-01-05", [plan])
    const { lists, snapshot } = await figures()
    const item = snapshot.items.find((one) => one.item.id === plan.id)?.item
    if (item === undefined) throw new Error("no plan")
    const draft = await shown(draftForPlan(item, { id: idOf("pays"), today: "2027-01-05" }))
    const later = await shown(draft, { do: "date", date: "2027-01-07" })
    const [sent, planned] = [draft, later].map((one) => sendingOf(one, lists, snapshot))
    if (sent?.as !== "entry" || planned?.as !== "plan") throw new Error("something else")
    await app.saveItem({ ...formOf(plan, plan.startsOn), version: plan.version, ...change })
    await expect(app.saveEntry({ ...sent.input, notFor: [plan.id] })).rejects.toThrow(old)
    await expect(app.saveItem(planned.input)).rejects.toThrow(old)
    expect(missing(await shown(draft), lists, "2027-01-05")).toBe("Enter an amount")
    expect(missing(await shown(later), lists, "2027-01-05")).toBe("Enter an amount")
    expect(await holds()).toEqual({ bank: 40_000_00, bike: -9_000_00, ravi: 7_000_00 })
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
