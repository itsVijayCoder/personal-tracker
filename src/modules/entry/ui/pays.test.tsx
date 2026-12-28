import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { moneyContracts, type PayBillInput } from "@/modules/money/domain"
import { AllEntries } from "@/modules/money/ui"
import { type SettleInput, timelineContracts } from "@/modules/timeline/domain"
import {
  billRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
} from "../../../../tests/fixtures/lists"
import {
  amountIs,
  balance,
  behind,
  button,
  effect,
  gone,
  message,
  open,
  pick,
  press,
  saved,
  screenForEach,
  sheet,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"
import { answer as reply } from "../../../../tests/helpers/money-server"

/*
 * Christmas Day 2026. Rent of ₹22,000 is due on the 28th. The internet bill of ₹500 was paid on the
 * 22nd. The bill of the everyday card of 20 November, ₹1,801, was due on 8 December, and the app
 * took it as paid. ₹300 were bought with the card since.
 */

const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const house = categoryOf("House").id
const bills = categoryOf("Bills").id
const paid = entryRow("Internet paid 2026-12-22", {
  ...{ itemId: idOf("Internet"), amount: 500_00, date: "2026-12-22", categoryId: bills },
  note: "Internet",
})
const guess = entryRow("Guess", {
  ...{ kind: "move", accountId: bank, toAccountId: card, amount: 1_801_00, date: "2026-12-08" },
  assumed: true,
})
screenForEach({
  balanceChecks: [
    checkRow("Main bank", 40_000_00, { date: "2026-12-01" }),
    checkRow("Everyday card", -1_801_00, { date: "2026-11-20" }),
    checkRow("Cash", 500_00),
    checkRow("Bike loan", 0),
    checkRow("Savings", 0),
    checkRow("Ravi", 800_00),
  ],
  items: [
    itemRow("Rent", { ...{ amount: 22_000_00, categoryId: house, startsOn: "2026-12-28" } }),
    itemRow("Internet", {
      rule: { repeats: "month", every: 1, day: 22 },
      ...{ startsOn: "2026-12-22", categoryId: bills },
    }),
  ],
  transactions: [
    paid,
    guess,
    entryRow("Socks", { accountId: card, amount: 300_00, date: "2026-12-24", note: "Socks" }),
  ],
  settlements: [settlementRow("Internet", "2026-12-22")],
  cardStatements: [
    billRow("Everyday card", {
      ...{ statementDate: "2026-11-20", dueDate: "2026-12-08", amount: 1_801_00 },
      transactionId: guess.id,
    }),
  ],
})

const question = (name: string) => page.getByRole("radiogroup", { name, exact: true })
const answer = (name: string, said: "Yes" | "No") =>
  userEvent.click(question(name).getByRole("radio", { name: said }))
const isSaid = (name: string, said: "Yes" | "No") =>
  expect.element(question(name).getByRole("radio", { name: said })).toBeChecked()
const problem = page.getByRole("alert").first()
const settled = () => behind.server.asked(timelineContracts.settle) as SettleInput[]
const billsPaid = () => behind.server.asked(moneyContracts.payBill) as PayBillInput[]

describe("an expense that looks like a bill", () => {
  const rent = "This is your Rent"

  it("pays it, unless somebody says no", async () => {
    await start()
    await type("21500")
    await expect.element(question(rent)).not.toBeInTheDocument()
    await pick("House")
    await isSaid(rent, "Yes")
    await expect.element(page.getByText("₹22,000, due Mon, 28 Dec")).toBeVisible()
    await press("Save ₹21,500")
    await expect.poll(message).toBe("₹21,500 paid for Rent")
    await gone()
    expect(settled()).toMatchObject([{ date: "2026-12-28", result: "paid" }])
    expect(saved()).toEqual([])
    expect((await behind.app.snapshot()).everydayToday).toEqual({})
  })

  it("is saved by itself when it is something else", async () => {
    await start()
    await type("21500")
    await pick("House")
    await answer(rent, "No")
    await press("Save ₹21,500")
    await expect.poll(message).toBe("₹21,500 saved to House")
    expect(saved()).toMatchObject([{ notFor: [idOf("Rent")] }])
    expect(settled()).toEqual([])
  })

  it("does not pay it by itself when the amounts are far apart, and shows both", async () => {
    await start()
    await type("300")
    await pick("House")
    await isSaid(rent, "No")
    await expect.element(page.getByText("₹22,000 and not ₹300, due Mon, 28 Dec")).toBeVisible()
    await answer(rent, "Yes")
    await press("Save ₹300")
    await expect.poll(message).toBe("₹300 paid for Rent")
    expect(settled()).toHaveLength(1)
  })

  it("is asked about again when the figures on the screen were old", async () => {
    await start()
    await type("500")
    await pick("Bills")
    // Paid by a person already, so there is nothing to ask.
    await expect.element(question("This is your Internet")).not.toBeInTheDocument()
    // Another device takes that payment back meanwhile.
    await behind.app.removeEntry({ id: paid.id, version: 1, bill: "reopened" })
    await press("Save ₹500")
    await expect.element(problem).toHaveTextContent("This may be Internet. Say whether it is.")
    await isSaid("This is your Internet", "Yes")
    await press("Save ₹500")
    await expect.poll(message).toBe("₹500 paid for Internet")
  })

  it("is stored once when the answer to it was lost", async () => {
    await start()
    await type("22000")
    await pick("House")
    behind.server.on(timelineContracts.settle, async (input) => {
      await behind.app.settle(input)
      throw new TypeError("no answer")
    })
    await press("Save ₹22,000")
    await expect.element(problem).toBeVisible()
    behind.server.on(timelineContracts.settle, behind.app.settle)
    await press("Save ₹22,000")
    await gone()
    const entries = await behind.app.rows("transactions")
    expect(entries.filter(({ itemId }) => itemId === idOf("Rent"))).toHaveLength(1)
  })

  describe("due every week, with a try that was stored though its answer was lost", () => {
    beforeEach(async () => {
      // The next date is near enough to be asked about at once.
      const weekly = { repeats: "week", every: 1, weekday: 5 } as const
      const [stored] = (await behind.app.rows("items")).filter(({ name }) => name === "Rent")
      await behind.app.saveItem({
        ...{ id: idOf("Rent"), version: stored?.version ?? 0, name: "Rent" },
        ...{ entryKind: "out", label: "bill", accountId: bank, toAccountId: null },
        ...{ amount: 22_000_00, categoryId: house, isMainIncome: false, startsOn: "2026-12-25" },
        ...{ rule: weekly, trialEnds: null, cancelUrl: null, tracksUse: false },
      })
      await start()
      await type("22000")
      await pick("House")
      await isSaid(rent, "Yes")
      behind.server.on(timelineContracts.settle, async (input) => {
        await behind.app.settle(input)
        throw new TypeError("no answer")
      })
      await press("Save ₹22,000")
      await expect.element(problem).toBeVisible()
      behind.server.on(timelineContracts.settle, reply(behind.app.settle))
    })
    const rents = async () =>
      (await behind.app.rows("transactions")).filter(({ itemId }) => itemId === idOf("Rent"))

    it("pays no second date", async () => {
      await behind.client.invalidateQueries()
      await press("Save ₹22,000")
      await gone()
      expect(await behind.app.rows("settlements")).toHaveLength(2)
    })

    it("says so when it was changed since, here and on another device", async () => {
      const [entry] = await rents()
      const input = settled()[0]?.entry
      if (entry === undefined || input === undefined) throw new Error("nothing was stored")
      await behind.app.saveEntry({ ...input, note: "Rent", version: 1 })
      await behind.app.saveEntry({ ...input, version: 2 })
      await behind.client.invalidateQueries()
      await press("Delete last")
      await type("5")
      await press(/^Save ₹/)
      await expect.element(page.getByText(/^The last try was saved/).first()).toBeVisible()
      expect(settled()).toHaveLength(1)
      expect(await rents()).toMatchObject([{ amount: 22_000_00 }])
    })

    it.each(["Yes", "No"] as const)(
      "asks what it pays when it repeats now, and goes on after %s",
      async (said) => {
        await behind.client.invalidateQueries()
        await press("Repeat, payback No")
        await userEvent.click(page.getByRole("radio", { name: "Monthly" }))
        await answer(rent, said)
        await press("Save ₹22,000")
        await gone()
        expect(await rents()).toHaveLength(1)
        expect(await behind.app.rows("settlements")).toHaveLength(2)
        expect(await behind.app.rows("items")).toHaveLength(said === "Yes" ? 2 : 3)
      },
    )
  })
})

describe("a transfer to a card whose bill the app took as paid", () => {
  const bill = "This pays the bill of Everyday card"

  it("is not saved before somebody has said what it is", async () => {
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹300")
    await expect
      .element(page.getByText("₹1,801 and not ₹300, taken as paid on Tue, 8 Dec"))
      .toBeVisible()
    await expect.element(button("Say what it pays")).toBeDisabled()
    await answer(bill, "No")
    await press("Save ₹300")
    await gone()
    expect(saved()).toMatchObject([{ amount: 300_00, paysBill: "2026-12-20" }])
    expect(await balance("Everyday card")).toBe(0)
  })

  it("takes the place of that payment, on the bill that is out since", async () => {
    const before = await balance("Main bank")
    await start("move")
    await press("Pay Everyday card")
    await answer(bill, "Yes")
    await amountIs("₹1,801")
    await expect.element(effect()).toHaveTextContent("Pays the bill due Fri, 8 Jan.")
    await press("Save ₹1,801")
    await gone()
    expect(billsPaid()).toMatchObject([
      { statementDate: "2026-11-20", entry: { amount: 1_801_00 } },
    ])
    expect(await balance("Main bank")).toBe(before)
    expect(await balance("Everyday card")).toBe(-300_00)
  })
})

describe("an entry that paid a bill", () => {
  const list = async (first: RegExp) => {
    open(
      <SearchParamsContext value={new URLSearchParams()}>
        <AllEntries />
      </SearchParamsContext>,
    )
    await press(first)
    await expect.element(sheet("Change entry")).toBeVisible()
  }
  const about = sheet("What about Internet?")
  const outcome = async () =>
    (await behind.app.rows("settlements")).map(({ result, transactionId }) => [
      result,
      transactionId,
    ])

  it.each([
    ["It has not gone out yet", "reopened"],
    ["Skip this one", "skipped"],
  ])("is deleted once somebody says what becomes of the bill: %s", async (words, result) => {
    await list(/^Internet/)
    await press("Delete")
    await expect.element(about).toBeVisible()
    await press(words)
    await expect.poll(message).toBe("Entry deleted")
    expect(await outcome()).toEqual([[result, null]])

    const { notice } = useNotice.getState()
    if (notice?.kind === "stored") notice.onUndo?.()
    await expect.poll(outcome).toEqual([["paid", paid.id]])
    expect(await behind.app.rows("transactions")).toHaveLength(3)
  })

  it("stays as it is when nobody says that", async () => {
    await list(/^Internet/)
    await press("Delete")
    await userEvent.keyboard("{Escape}")
    await expect.element(about).not.toBeInTheDocument()
    await expect.element(sheet("Change entry")).toBeVisible()
    expect(await outcome()).toEqual([["paid", paid.id]])
  })

  it("asks the same when it becomes something else, and not for another amount", async () => {
    await list(/^Internet/)
    await type("0")
    await press("Save changes")
    await expect.poll(message).toBe("Entry changed")
    await gone("Change entry")
    expect(await outcome()).toEqual([["paid", paid.id]])

    await press(/^Internet/)
    await userEvent.click(page.getByRole("radio", { name: "Income", exact: true }))
    await pick("Salary")
    await press("Save changes")
    await press("It has not gone out yet")
    await gone("Change entry")
    expect(await outcome()).toEqual([["reopened", null]])
  })

  it("of a card says which bill has it now", async () => {
    await list(/^Everyday card bill/)
    await press("Delete")
    await expect.poll(message).toBe("Entry deleted. What it paid is on the bill due Fri, 8 Jan now")
    expect(await balance("Everyday card")).toBe(-2_101_00)
  })
})
