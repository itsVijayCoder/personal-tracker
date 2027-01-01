import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import type { DateKey } from "@/shared/date"
import {
  amountIs,
  balance,
  behind,
  button,
  field,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { refuse } from "../../../../tests/helpers/fake-server"
import { answer as answerOf } from "../../../../tests/helpers/money-server"
import { AskingGoals } from "@/modules/money/ui"
import { type ItemInput, timelineContracts } from "../domain"
import { BillsAndSubscriptions } from "./repeating-lists"

/* Christmas Day 2026, a Friday, on the lists of the Add screen. */

const monthly = (day: number) => ({ repeats: "month", every: 1, day }) as const
const rent = itemRow("Rent", {
  ...{ amount: 22_000_00, categoryId: categoryOf("House").id },
  ...{ rule: monthly(5), startsOn: "2027-01-05" },
})
const films = itemRow("Films", {
  ...{ amount: 649_00, label: "subscription", categoryId: categoryOf("Subscriptions").id },
  ...{ rule: monthly(9), startsOn: "2027-01-09", tracksUse: true },
  cancelUrl: "https://films.example/cancel",
})
const paper = itemRow("Paper", {
  ...{ amount: 1_200_00, label: "subscription", categoryId: categoryOf("Subscriptions").id },
  rule: { repeats: "year", every: 1, day: 8 },
  startsOn: "2027-08-08",
})
const salary = itemRow("Salary", {
  ...{ amount: 80_000_00, entryKind: "in", label: "income", isMainIncome: true },
  ...{ categoryId: categoryOf("Salary").id, rule: monthly(20), startsOn: "2026-12-20" },
})

screenForEach({ items: [rent, films, paper, salary] })

const row = (name: string | RegExp) => page.getByRole("button", { name })
const part = (name: string) => page.getByRole("region", { name })
const says = (where: { query: () => Element | null }, words: string | RegExp) =>
  expect.poll(() => where.query()?.textContent ?? "").toMatch(words)
const show = async () => {
  open(<BillsAndSubscriptions />)
  await expect.element(part("Bills")).toBeVisible()
}
const saved = () => behind.server.asked(timelineContracts.saveItem) as ItemInput[]

describe("the lists", () => {
  it("say what each costs, when it comes next and what waits", async () => {
    await show()
    await says(part("Bills"), /5 Jan.*Rent.*Monthly.*₹22,000/)
    await says(part("Subscriptions"), /9 Jan.*Films.*Monthly.*₹649/)
    await says(part("Subscriptions"), /8 Aug.*Paper.*Yearly.*₹1,200/)
    await says(part("Salary and other income"), /20 Dec.*Salary.*Not in yet.*\+₹80,000/)
  })

  it("count a yearly price as one twelfth in what they cost together", async () => {
    await show()
    await says(part("Subscriptions"), "₹749 a month")
  })

  it("say what they are good for while there is nothing in them", async () => {
    await putBehind({})
    await show()
    await says(part("Bills"), /^BillsAdd billRent, electricity/)
    expect(page.getByText("Together").elements()).toEqual([])
  })
})

describe("a subscription", () => {
  const openFilms = async () => {
    await show()
    await userEvent.click(row(/Films/))
    await expect.element(sheet("Films")).toBeVisible()
  }

  it("counts each use of this week", async () => {
    await openFilms()
    await says(sheet("Films"), "₹649 a month, ₹7,788 a year")
    await says(sheet("Films"), "Used this weekNot yet")
    await press("Used it today")
    await says(sheet("Films"), "Used this weekonce")
    await press("Used it today")
    await says(sheet("Films"), "Used this week2 times")
    await expect.poll(message).toBe("Films used 2 times this week")
    expect((await behind.app.snapshot()).details[films.id]?.uses).toMatchObject([
      { weekOf: "2026-12-21", count: 2 },
    ])
    await press("Keep it")
    await gone("Films")
    await says(part("Subscriptions"), "Monthly, used 2 times this week")
  })

  it("ends here only, and leads to the page where it is cancelled", async () => {
    await openFilms()
    await press("Cancel it")
    await gone("Films")
    await expect.poll(message).toBe("Films ended here. Cancel it with the provider too")
    const { notice } = useNotice.getState()
    expect(notice).toMatchObject({
      link: { label: "Open cancel page", href: "https://films.example/cancel" },
    })
    await expect.element(row(/Films/)).not.toBeInTheDocument()
    if (notice?.kind === "stored") notice.onUndo?.()
    await expect.element(row(/Films/)).toBeVisible()
  })

  it("that has ended has nothing left to change, only its last date to answer", async () => {
    const ended = itemRow("Films", { ...films, startsOn: "2026-12-09", endsOn: "2026-12-10" })
    await putBehind({ items: [ended] })
    await behind.app.settle({ itemId: films.id, date: "2026-12-09", result: "reopened" })
    await openFilms()
    await says(sheet("Films"), "Not paid yet, due Wed, 9 Dec")
    expect(row(/Change it/).elements()).toEqual([])
    await expect.element(button("Skip this one")).toBeVisible()
  })

  it("is not counted any more once it is always on", async () => {
    await openFilms()
    await userEvent.click(row(/Change it/))
    await userEvent.click(page.getByRole("switch", { name: "Track its use" }))
    await press("Save changes")
    await gone("Films")
    await expect.poll(message).toBe("Films saved")
    // Nobody typed an amount, so the one that is stored stays.
    expect(saved()).toMatchObject([{ tracksUse: false, startsOn: "2027-01-09" }])
    expect(saved()[0]).not.toHaveProperty("amount")
    const items = await behind.app.rows("items")
    expect(items.filter(({ name }) => name === "Films")).toMatchObject([{ amount: 649_00 }])
    await userEvent.click(row(/Films/))
    await expect.element(sheet("Films")).toBeVisible()
    expect(button("Used it today").elements()).toEqual([])
  })
})

describe("a bill", () => {
  it("is added with its next day, a week ahead unless told otherwise", async () => {
    await show()
    await press("Add bill")
    await expect.element(sheet("New bill")).toBeVisible()
    await userEvent.click(sheet("New bill").getByRole("button", { name: "Add bill" }))
    await expect.element(page.getByText("Give it a name.")).toBeVisible()
    await userEvent.fill(field("Name"), "Electricity")
    await userEvent.fill(field("Amount"), "1450")
    await userEvent.click(sheet("New bill").getByRole("button", { name: "Add bill" }))
    await gone("New bill")
    await expect.poll(message).toBe("Electricity added")
    expect(saved()).toMatchObject([
      {
        ...{ label: "bill", amount: 1_450_00, startsOn: "2027-01-01" },
        ...{ rule: monthly(1), categoryId: categoryOf("Bills").id },
        accountId: idOf("Everyday card"),
      },
    ])
    await says(part("Bills"), /1 Jan.*Electricity.*5 Jan.*Rent/)
  })

  it("has another price from its next date on", async () => {
    await show()
    await userEvent.click(row(/Rent/))
    await userEvent.fill(field("Amount"), "24000")
    await press("Save changes")
    await gone("Rent")
    await says(part("Bills"), /5 Jan.*Rent.*₹24,000/)
  })

  it("says which open day keeps its price, when a later one is paid", async () => {
    const paidAhead = settlementRow("Rent", "2027-02-05", { result: "skipped" })
    await putBehind({ items: [rent], settlements: [paidAhead] })
    await show()
    await userEvent.click(row(/Rent/))
    await expect.element(field("Due next on")).toHaveValue("2027-03-05")
    await says(
      sheet("Rent"),
      "Another amount or day holds from here on. Tue, 5 Jan is still open and stays at ₹22,000.",
    )
    await userEvent.fill(field("Amount"), "24000")
    await press("Save changes")
    await gone("Rent")
    await says(part("Bills"), /5 Jan.*Rent.*₹22,000/)
  })

  it("ends, and is there again after Undo", async () => {
    await show()
    await userEvent.click(row(/Rent/))
    await press("End it")
    await expect.poll(message).toBe("Rent deleted")
    await expect.element(row(/Rent/)).not.toBeInTheDocument()
    const { notice } = useNotice.getState()
    if (notice?.kind === "stored") notice.onUndo?.()
    await expect.element(row(/Rent/)).toBeVisible()
  })
})

describe("a planned transfer into the savings", () => {
  const goals = [goalRow("Bike"), goalRow("Trip", { position: 1 })]
  const putBy = itemRow("Put by", {
    ...({ entryKind: "move", label: "move", toAccountId: idOf("Savings") } as const),
    ...{ amount: 1_000_00, startsOn: "2027-01-05", goalId: idOf("Bike") },
  })
  const goal = page.getByRole("radiogroup", { name: "Goal" })

  it("has a goal, which can be another", async () => {
    await putBehind({ items: [putBy], goals })
    await show()
    await userEvent.click(row(/Put by/))
    await expect.element(goal.getByRole("radio", { name: "Bike" })).toBeChecked()
    await userEvent.click(goal.getByRole("radio", { name: "Trip" }))
    await press("Save changes")
    await gone("Put by")
    expect(saved()).toMatchObject([{ goalId: idOf("Trip") }])
  })

  it("is not asked for a goal by a bill that the bank pays", async () => {
    await putBehind({ items: [rent], goals })
    await show()
    await userEvent.click(row(/Rent/))
    await expect.element(field("Name")).toBeVisible()
    expect(goal.elements()).toEqual([])
  })
})

describe("a salary that has not come", () => {
  const openSalary = async () => {
    await show()
    await userEvent.click(row(/Salary/))
    await says(sheet("Salary"), "Not in yet, due Sun, 20 Dec")
  }

  it("comes in today, not on the day it was due, as the bank was checked since", async () => {
    const before = (await balance("Main bank")) ?? 0
    await openSalary()
    await press("It came in")
    await gone("Salary")
    await expect.poll(message).toBe("Salary came in")
    expect(await balance("Main bank")).toBe(before + 80_000_00)
    await says(part("Salary and other income"), /20 Jan.*Salary/)
  })

  it.each([
    ["Yes", 0],
    ["No", 80_000_00],
  ])("asks whether the bank held it when that was checked today: %s", async (answer, more) => {
    await putBehind({
      ...{ items: [salary], accounts: [accountRow("Main bank"), accountRow("Savings")] },
      balanceChecks: [
        checkRow("Main bank", 90_000_00, { date: "2026-12-25" }),
        checkRow("Savings", 0, { date: "2026-12-25" }),
      ],
    })
    await openSalary()
    const question = page.getByRole("radiogroup", { name: "Was this before you checked?" })
    await expect.element(question).toHaveAccessibleDescription("Main bank")
    await expect.element(question.getByRole("radio", { name: "No" })).toBeChecked()
    await userEvent.click(question.getByRole("radio", { name: answer }))
    await press("It came in")
    await gone("Salary")
    expect(await balance("Main bank")).toBe(90_000_00 + more)
  })

  it("is asked nothing when the bank was checked on another day", async () => {
    await openSalary()
    expect(page.getByText("Was this before you checked?").elements()).toEqual([])
  })

  it("stands still after a lost answer, and sends the very same once more", async () => {
    const before = (await balance("Main bank")) ?? 0
    await openSalary()
    behind.server.on(timelineContracts.settle, async (input) => {
      await behind.app.settle(input)
      return refuse("unexpected", "Something broke.")
    })
    await press("It came in")
    await says(sheet("Salary"), "The last try may have worked. Try again to be sure.")
    // The list knows by now that the next one is in January.
    await expect.poll(() => document.body.textContent).toMatch(/20 Jan.*Salary/)
    await expect.element(button("Skip this one")).toBeDisabled()
    behind.server.on(timelineContracts.settle, answerOf(behind.app.settle))
    await press("Try again")
    await gone("Salary")
    await expect.poll(message).toBe("Salary came in")
    const [first, again, ...more] = behind.server.asked(timelineContracts.settle)
    expect(again).toEqual(first)
    expect(more).toEqual([])
    expect(await balance("Main bank")).toBe(before + 80_000_00)
  })

  it("is skipped, and the next one stays", async () => {
    const before = await balance("Main bank")
    await openSalary()
    await press("Skip this one")
    await expect.poll(message).toBe("Salary skipped for Sun, 20 Dec")
    expect(await balance("Main bank")).toBe(before)
    await says(part("Salary and other income"), /20 Jan.*Salary/)
  })
})

describe("a move that repeats for a goal", () => {
  it("gives it what is moved, also when that is said by hand", async () => {
    await putBehind({
      goals: [goalRow("Bike")],
      items: [
        itemRow("Put by", {
          ...({ entryKind: "move", label: "move", toAccountId: idOf("Savings") } as const),
          ...{ amount: 1_000_00, rule: monthly(24), startsOn: "2026-12-24", goalId: idOf("Bike") },
        }),
      ],
    })
    await show()
    await userEvent.click(row(/Put by/))
    await press("It is done")
    await gone("Put by")
    await expect.poll(async () => (await behind.app.lists()).goals[0]?.holds).toBe(1_000_00)
  })

  it("keeps what was said about it when nobody wants to say which goal it came from", async () => {
    await putBehind({
      goals: [goalRow("Bike", { opening: 10_000_00 })],
      accounts: [
        accountRow("Main bank"),
        accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      ],
      balanceChecks: [
        checkRow("Main bank", 90_000_00, { date: "2026-12-25" }),
        checkRow("Savings", 10_000_00),
      ],
      items: [
        itemRow("To the bank", {
          ...({ entryKind: "move", label: "move", accountId: idOf("Savings") } as const),
          ...{ toAccountId: idOf("Main bank"), amount: 1_000_00 },
          ...{ rule: monthly(25), startsOn: "2026-12-25" },
        }),
      ],
    })
    open([<BillsAndSubscriptions key="lists" />, <AskingGoals key="asks" />])
    await expect.element(part("Bills")).toBeVisible()
    await userEvent.click(row(/To the bank/))
    const wasBefore = page
      .getByRole("radiogroup", { name: "Was this before you checked?" })
      .getByRole("radio", { name: "Yes" })
    await userEvent.click(wasBefore)
    await press("It is done")
    const question = page.getByRole("dialog", { name: "This comes out of Bike" })
    await expect.element(question).toBeVisible()
    await userEvent.keyboard("{Escape}")
    await expect.element(question).not.toBeInTheDocument()
    await says(sheet("To the bank"), "Not saved. Say which goal it came from")
    await expect.element(wasBefore).toBeChecked()
    expect(await balance("Savings")).toBe(10_000_00)

    await press("It is done")
    await userEvent.click(question.getByRole("button", { name: "Save", exact: true }))
    await gone("To the bank")
    await expect.poll(message).toBe("To the bank is done")
    expect(await balance("Savings")).toBe(9_000_00)
    expect(await balance("Main bank")).toBe(90_000_00)
  })
})

describe("a planned transfer to a loan", () => {
  const extra = itemRow("Extra", {
    ...({ entryKind: "move", label: "move", toAccountId: idOf("Bike loan") } as const),
    ...{ amount: 5_000_00, rule: monthly(25), startsOn: "2026-12-25" },
  })
  const monthlyPayment = itemRow("Bike loan payment", {
    ...({ entryKind: "move", label: "loan", toAccountId: idOf("Bike loan") } as const),
    ...{ seriesId: idOf("Bike loan"), amount: 2_000_00, rateBps: 0, rule: monthly(5) },
    ...{ startsOn: "2027-01-05", categoryId: null },
  })
  const owing = (owed: number, checked: { date?: DateKey } = {}) =>
    putBehind({
      accounts: [
        accountRow("Main bank"),
        accountRow("Bike loan", { position: 1, typeId: typeOf("Loan").id }),
      ],
      balanceChecks: [checkRow("Main bank", 40_000_00), checkRow("Bike loan", 0 - owed, checked)],
      items: [extra, monthlyPayment],
    })

  it("takes no more than is owed on it", async () => {
    await owing(1_000_00)
    await show()
    await userEvent.click(row(/Extra/))
    await says(sheet("Extra"), "It is done means ₹1,000 today.")
    await press("It is done")
    await gone("Extra")
    expect(await balance("Bike loan")).toBe(0)
    expect(await balance("Main bank")).toBe(39_000_00)
  })

  it("takes the last paise, which are less than anybody may type", async () => {
    await owing(50)
    await show()
    await userEvent.click(row(/Extra/))
    await says(sheet("Extra"), "It is done means ₹0.50 today.")
    await press("It is done")
    await gone("Extra")
    expect(await balance("Bike loan")).toBe(0)
  })

  it.each([
    [0, "Nothing is owed on this any more."],
    [1_000_00, "It is done means ₹1,000 today."],
  ])("was paid in full where a check of the loan had it: %s", async (owed, words) => {
    await owing(owed, { date: "2026-12-25" })
    await show()
    await userEvent.click(row(/Extra/))
    await says(sheet("Extra"), words)
    const question = page.getByRole("radiogroup", { name: "Was this before you checked?" })
    await userEvent.click(question.getByRole("radio", { name: "Yes" }))
    await says(sheet("Extra"), "It is done means ₹5,000 today.")
    await press("It is done")
    await gone("Extra")
    expect(await balance("Bike loan")).toBe(0 - owed)
    expect(await balance("Main bank")).toBe(35_000_00)
  })

  it("still says what was sent after a lost answer, though the loan is cleared by now", async () => {
    await owing(1_000_00)
    await show()
    await userEvent.click(row(/Extra/))
    behind.server.on(timelineContracts.settle, async (input) => {
      await behind.app.settle(input)
      return refuse("unexpected", "Something broke.")
    })
    await press("It is done")
    await says(sheet("Extra"), "The last try may have worked. Try again to be sure.")
    // The next one is in January by now.
    await expect.poll(() => document.body.textContent).toMatch(/25 Jan.*Extra/)
    await says(sheet("Extra"), "It is done means ₹1,000 today.")
    behind.server.on(timelineContracts.settle, answerOf(behind.app.settle))
    await press("Try again")
    await gone("Extra")
    expect(await balance("Main bank")).toBe(39_000_00)
  })

  it("that somebody else pays takes no more either, and the rest stays planned", async () => {
    const back = itemRow("Ravi pays back", {
      ...({ entryKind: "move", label: "move", accountId: idOf("Ravi") } as const),
      ...{ toAccountId: idOf("Bike loan"), amount: 5_000_00, since: 1 },
      ...({ rule: { repeats: "once" }, startsOn: "2026-12-24" } as const),
    })
    await putBehind({
      accounts: [
        accountRow("Main bank"),
        accountRow("Bike loan", { position: 1, typeId: typeOf("Loan").id }),
        personRow("Ravi"),
      ],
      balanceChecks: [
        ...[checkRow("Main bank", 40_000_00), checkRow("Bike loan", -1_000_00)],
        checkRow("Ravi", 5_000_00),
      ],
      items: [back, monthlyPayment],
    })
    await show()
    await userEvent.click(row(/Ravi pays back/))
    await says(sheet("Ravi pays back"), "It is done means ₹1,000 today.")
    await press("It is done")
    await gone("Ravi pays back")
    expect(await balance("Bike loan")).toBe(0)
    expect(await balance("Ravi")).toBe(4_000_00)
    await says(part("Transfers"), /Ravi pays back.*₹4,000/)
  })

  it("can only be skipped once nothing is owed any more", async () => {
    await owing(0)
    await show()
    await userEvent.click(row(/Extra/))
    await says(sheet("Extra"), "Nothing is owed on this any more.")
    await expect.element(button("It is done")).toBeDisabled()
    await press("Skip this one")
    await gone("Extra")
    expect(await balance("Main bank")).toBe(40_000_00)
  })
})

describe("the bill of a card", () => {
  const owing = {
    accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
    balanceChecks: [
      checkRow("Main bank", 31_221_00),
      checkRow("Everyday card", -1_801_00, { date: "2026-12-10" }),
    ],
  }

  it("is paid on the Add screen, all that is left of it", async () => {
    await putBehind(owing)
    await show()
    await says(part("Card bills"), /8 Jan.*Everyday card.*Bill of Sun, 20 Dec.*₹1,801/)
    await userEvent.click(row(/Everyday card/))
    await amountIs("₹1,801")
    await press("Save ₹1,801")
    await gone()
    expect(await balance("Everyday card")).toBe(0)
    await expect.element(part("Card bills")).not.toBeInTheDocument()
  })

  it("waits when it has not gone out yet, and can be paid from here", async () => {
    // Of 1 December, due on the 10th.
    await putBehind({
      ...owing,
      accounts: [
        accountRow("Main bank"),
        cardRow("Everyday card", { position: 1, statementDay: 1, dueDay: 10 }),
      ],
      balanceChecks: [
        checkRow("Main bank", 31_221_00),
        checkRow("Everyday card", -801_00, { date: "2026-11-30" }),
      ],
      cardStatements: [
        {
          ...{ id: idOf("old bill"), version: 1, updatedAt: 0, accountId: idOf("Everyday card") },
          ...{ statementDate: "2026-12-01", dueDate: "2026-12-10", amount: 801_00 },
          ...{ confirmed: false, reopened: true, transactionId: null },
          ...{ endsOn: "2027-01-01", paidFromId: idOf("Main bank") },
        },
      ],
    })
    await show()
    await says(part("Card bills"), /10 Dec.*Waits until you pay it.*₹801/)
    await userEvent.click(row(/Everyday card/))
    await amountIs("₹801")
    await press("Save ₹801")
    await gone()
    expect(await balance("Everyday card")).toBe(0)
  })
})

describe("a planned transfer to a card", () => {
  const plan = itemRow("Card payment", {
    ...({ entryKind: "move", label: "move", toAccountId: idOf("Everyday card") } as const),
    ...{ amount: 801_00, startsOn: "2026-12-25", rule: { repeats: "once" } },
  })
  const question = page.getByRole("radiogroup", { name: "This pays the bill of Everyday card" })

  it.each([
    ["Yes", "2026-12-01", 0],
    ["No", null, 801_00],
  ])("says what it pays when its bill was taken as paid: %s", async (answer, paysBill, left) => {
    // The bill of 1 December was due on the 10th.
    await putBehind({
      items: [plan],
      accounts: [
        accountRow("Main bank"),
        cardRow("Everyday card", { position: 1, statementDay: 1, dueDay: 10 }),
      ],
      balanceChecks: [
        checkRow("Main bank", 31_221_00),
        checkRow("Everyday card", -801_00, { date: "2026-11-30" }),
      ],
    })
    await show()
    await userEvent.click(row(/Card payment/))
    await expect.element(button("Say what it pays")).toBeDisabled()
    // The job leaves this one to a person.
    expect(page.getByText(/Without an answer/).elements()).toEqual([])
    await userEvent.click(question.getByRole("radio", { name: answer }))
    await press("It is done")
    await gone("Card payment")
    await expect.poll(message).toBe("Card payment is done")
    expect(behind.server.asked(timelineContracts.settle)).toMatchObject([{ entry: { paysBill } }])
    expect(await balance("Everyday card")).toBe(left)
  })
})
