import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  behind,
  button,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { timelineContracts } from "../domain"
import { PlanScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./loan-plan-sheet"
import "./plan-lists"

/*
 * Christmas Day 2026. ₹60,000 in the bank. The bike costs 12% and the laptop 24%, and both are paid
 * on 5 January.
 */
const pays = (name: string, amount: number, rateBps: number | null, change: object = {}) =>
  itemRow(`${name} payment`, {
    ...({ entryKind: "move", label: "loan", toAccountId: idOf(name) } as const),
    ...{ seriesId: idOf(name), amount, rateBps, startsOn: "2027-01-05", categoryId: null },
    ...change,
  })
const loanRow = (name: string, position: number) =>
  accountRow(name, { position, typeId: typeOf("Loan").id })
const owing = (items: ReturnType<typeof pays>[], bike = 90_000_00) => ({
  accounts: [
    accountRow("Main bank"),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    loanRow("Bike loan", 3),
    loanRow("Laptop loan", 4),
  ],
  balanceChecks: [
    checkRow("Main bank", 60_000_00),
    checkRow("Everyday card", 0),
    checkRow("Savings", 30_000_00),
    checkRow("Bike loan", -bike),
    checkRow("Laptop loan", -40_000_00),
  ],
  items,
})
const both = [pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 3_000_00, 2400)]
screenForEach(owing(both))

const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const debt = page.getByRole("region", { name: "Debt", exact: true })
const plan = sheet("Make this my plan")
const debtSays = (text: string | RegExp) => expect.poll(() => words(debt)).toMatch(text)
const planSays = (text: string | RegExp) => expect.poll(() => words(plan)).toMatch(text)
const show = () => {
  open(
    <WithAddress>
      <PlanScreen />
    </WithAddress>,
  )
}
const slider = page.getByRole("slider", { name: "Extra debt payment each month" })
/** One step is ₹1,000. */
const slide = async (steps: number) => {
  await expect.element(slider).toBeVisible()
  ;(slider.element() as HTMLElement).focus()
  await userEvent.keyboard("{Home}")
  for (let step = 0; step < steps; step++) await userEvent.keyboard("{ArrowRight}")
}
const makePlan = async (steps = 5) => {
  await slide(steps)
  await press("Make this my plan")
  await expect.element(plan).toBeVisible()
}
const store = () => userEvent.click(plan.getByRole("button", { name: "Make this my plan" }))
const laptop = async () => (await behind.app.account("Laptop loan")).payment?.amount

describe("debt on Plan", () => {
  it("says what is left and when it is gone, and what more each month would do", async () => {
    show()
    await debtSays(/₹1,30,000 left/)
    await debtSays(/Pay ₹0 extra each month\s*Debt-free in \d+ months, in \w+ \d{4}\./)
    await expect.element(button("Make this my plan")).not.toBeInTheDocument()
    await slide(5)
    await debtSays(/Pay ₹5,000 extra/)
    await debtSays(/Debt-free \d+ months sooner, in \w+ \d{4}\. Saves ₹[\d,.]+\./)
  })

  it("offers no more than one payment can be", async () => {
    await putBehind(
      owing([pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 99_97_500_00, 2400)]),
    )
    show()
    await slide(1)
    await userEvent.keyboard("{End}")
    await debtSays(/Pay ₹2,000 extra/)
  })

  it("offers nothing extra for a payment that can be no more", async () => {
    await putBehind(owing([pays("Laptop loan", 99_99_500_00, 2400)]))
    show()
    await debtSays(/The others are gone/)
    await expect.element(slider).not.toBeInTheDocument()
  })

  it("is not there without a loan", async () => {
    await putBehind({
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 1_00)],
    })
    show()
    await expect.element(page.getByRole("region", { name: "Saving for" })).toBeVisible()
    await expect.element(debt).not.toBeInTheDocument()
  })

  it("names a loan that never clears, with the least that would clear it", async () => {
    // 1% of a lakh is ₹1,000 a month.
    await putBehind(owing([pays("Bike loan", 100_00, 1200), pays("Laptop loan", 3_000_00, 2400)]))
    show()
    await debtSays(/Bike loan At this payment it never clears\. ₹[\d,.]+ a month would clear it\./)
  })

  it("does not say never of one that takes more than a hundred years", async () => {
    // ₹1,20,100 at ₹100 a month.
    const { accounts, balanceChecks, items } = owing([pays("Bike loan", 100_00, 0)], 1_20_100_00)
    await putBehind({
      ...{ items, accounts: accounts.slice(0, 4) },
      balanceChecks: balanceChecks.slice(0, 4),
    })
    show()
    await debtSays(/At these payments your loans take more than a hundred years\./)
    await slide(1)
    await debtSays(
      /Debt-free in \d+ months, in \w+ \d+\. Without it, in more than a hundred years\./,
    )
  })

  it("names a loan that nothing pays, and does not call you debt-free without it", async () => {
    await putBehind(owing([pays("Laptop loan", 3_000_00, 2400)]))
    show()
    await debtSays(/Bike loan No monthly payment is planned for it\./)
    await debtSays(/The others are gone in \d+ months/)
    expect(words(debt)).not.toContain("Debt-free")
  })

  it("says that a rate is not known", async () => {
    await putBehind(owing([pays("Bike loan", 4_000_00, null), pays("Laptop loan", 3_000_00, 2400)]))
    show()
    await debtSays(/Bike loan .*Its rate is not known, so its interest is counted as nothing\./)
  })

  it("says nothing of how long it takes while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    show()
    await debtSays("Show amounts to see what paying more each month would do.")
    expect(words(debt)).not.toMatch(/month\w* sooner|Debt-free|\d,\d/)
  })

  it("says only what is missing of a loan while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    // One without a rate, and one that never clears.
    await putBehind(owing([pays("Bike loan", 4_000_00, null), pays("Laptop loan", 100_00, 2400)]))
    show()
    await debtSays(/Bike loan Its rate is not known\./)
    expect(words(debt)).not.toMatch(/Gone in|20\d\d|never|Laptop loan/)
  })

  it("names a loan that nothing pays, also while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    await putBehind(owing([pays("Laptop loan", 3_000_00, 2400)]))
    show()
    await debtSays(/Bike loan No monthly payment is planned for it\./)
  })
})

describe("Make this my plan", () => {
  it("says which loan gets it, who pays and what is safe then, and stores it", async () => {
    show()
    await makePlan()
    await planSays(/Laptop loan gets ₹8,000 each month instead of ₹3,000, from Tue, 5 Jan on\./)
    await planSays("It has the highest rate")
    // 60,000 less 10,000 of cushion, and the payments of 4,000 and 3,000.
    await planSays(/Main bank pays it\. Safe to spend is ₹38,000 then, not ₹43,000\./)
    await store()
    await gone("Make this my plan")
    expect(await laptop()).toBe(8_000_00)
    expect(message()).toBe("Laptop loan gets ₹8,000 a month from its next payment on")
    await debtSays(/Pay ₹0 extra each month/)
  })

  it("says that an account that is not counted changes nothing there", async () => {
    const paidFrom = { accountId: idOf("Savings") }
    await putBehind(
      owing([pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 3_000_00, 2400, paidFrom)]),
    )
    show()
    await makePlan()
    await planSays("Savings pays it. It is not counted in safe to spend, so that stays the same.")
  })

  it("compares it with no loan that the payment of today clears", async () => {
    const today = { startsOn: "2026-12-25", rule: { repeats: "month", every: 1, day: 25 } }
    await putBehind(
      owing([pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 50_000_00, 2400, today)]),
    )
    show()
    await makePlan()
    await planSays(/Bike loan gets .*It is the loan that you pay each month\./)
  })

  describe("of an account that is not counted, which spares one that is", () => {
    const paidFrom = { accountId: idOf("Savings") }
    const once = { repeats: "once" } as const
    const items = [
      pays("Bike loan", 1_000_00, 0, paidFrom),
      itemRow("Extra for the bike", {
        ...({ entryKind: "move", label: "move", toAccountId: idOf("Bike loan") } as const),
        ...{ amount: 1_000_00, startsOn: "2027-01-10", rule: once },
      }),
    ]

    it("says what is safe then", async () => {
      await putBehind(owing(items, 2_000_00))
      show()
      // With the extra transfer it is gone in January, whatever is paid each month.
      await debtSays(/in January/)
      await makePlan(1)
      // The bank keeps the 1,000 of the 10th, as Savings has cleared the loan by then.
      await planSays(/Savings pays it\. Safe to spend is ₹50,000 then, not ₹49,000\./)
    })

    it("says that a shortfall is covered then", async () => {
      const { balanceChecks, ...others } = owing(items, 2_000_00)
      const [, ...checks] = balanceChecks
      await putBehind({
        ...others,
        balanceChecks: [checkRow("Main bank", 10_000_00), ...checks],
      })
      show()
      await debtSays(/in January/)
      await makePlan(1)
      await planSays(
        /Savings pays it\. You would then no longer be ₹1,000 short of your cushion and bills, and safe to spend is ₹0\./,
      )
    })
  })

  it("shows the new facts when the payment was changed elsewhere, and stores those", async () => {
    show()
    await makePlan()
    await behind.app.saveLoanPlan({
      ...{ loanId: idOf("Laptop loan"), was: 3_000_00, now: 3_500_00 },
      ...{ payerId: idOf("Main bank"), from: "2027-01-05" },
    })
    await store()
    await planSays("This was changed somewhere else in the meantime.")
    await planSays(/gets ₹8,500 each month instead of ₹3,500/)
    await store()
    await gone("Make this my plan")
    expect(await laptop()).toBe(8_500_00)
  })

  it("shows the account that pays it by now, before it takes more from that", async () => {
    show()
    await makePlan()
    await planSays("Main bank pays it.")
    const { id, version, typeId, behaviour, colour } = await behind.app.account("Laptop loan")
    await behind.app.saveAccount({
      ...{ id, version, typeId, behaviour, colour, name: "Laptop loan", opening: null },
      details: {
        ...{ rateBps: 2400, payment: 3_000_00, paymentDay: 5, paidFromId: idOf("Savings") },
      },
    })
    await store()
    await planSays("This was changed somewhere else in the meantime.")
    await planSays("Savings pays it.")
    expect(await laptop()).toBe(3_000_00)
  })

  it("is stored once when the answer is lost", async () => {
    show()
    await makePlan()
    const { app, server } = behind
    server.on(moneyContracts.saveLoanPlan, async (input) => {
      await app.saveLoanPlan(input)
      throw new TypeError("no answer")
    })
    await store()
    await planSays("The last try may have worked.")
    await planSays(/gets ₹8,000 each month instead of ₹3,000/)
    server.on(moneyContracts.saveLoanPlan, (input) => app.saveLoanPlan(input))
    await userEvent.click(plan.getByRole("button", { name: "Try again" }))
    await gone("Make this my plan")
    expect(await laptop()).toBe(8_000_00)
  })

  it("shows nothing old when the figures cannot be read again", async () => {
    show()
    await makePlan()
    behind.server.on(timelineContracts.home, () => refuse("rule", "Busy just now."))
    await behind.client.invalidateQueries()
    await expect.poll(() => document.body.textContent).toContain("Busy just now.")
    expect(document.body.textContent).not.toContain("each month instead of")
  })
})
