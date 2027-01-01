import type { Page } from "@playwright/test"
import {
  accountRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
  useRow,
} from "../fixtures/lists"
import { add, balanceOf, button, choice, field, openAdd, type } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/*
 * The story of this milestone. Meena decides about the rest of December on Christmas Day 2026, a
 * week before the salary, and safe to spend is added up here after every step. All is in rupees.
 */

const state = process.env.E2E_STATE ?? ""
const has = { bank: 90_000, second: 1_000 }
const cushion = 10_000
/** What leaves before the salary. The laptop is paid off, so its 500 a month go nowhere. */
const planned = { phone: 3_000, music: 119, rent: 20_000, films: 499 }

const inRupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true })
const sheet = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true })
const stack = (page: Page) => part(page, "Decisions")
const press = (page: Page, name: string | RegExp) => button(page, name).click()
const asks = (page: Page, title: string) =>
  expect(stack(page).getByRole("article").getByRole("heading")).toHaveText(title)
const asksNothing = (page: Page) => expect(stack(page).getByText("Nothing needs you")).toBeVisible()

/** Home says this, and so does the figure over the bar of Plan. */
async function safeIs(page: Page, amount: number) {
  await page.goto("/money/plan")
  await expect(page.getByRole("img", { name: /^What your money is for/ })).toBeVisible()
  await expect(page.getByText(inRupees(amount), { exact: true }).first()).toBeVisible()
  await page.goto("/")
  await homeSays(page, amount)
}
const homeSays = (page: Page, amount: number) =>
  expect(page.getByRole("slider")).toHaveAttribute(
    "aria-valuetext",
    `Today, ${inRupees(amount)} safe to spend`,
  )

const homeIsShort = (page: Page, amount: number) =>
  expect(page.getByRole("slider")).toHaveAttribute(
    "aria-valuetext",
    `Today, ${inRupees(amount)} short on Monday`,
  )

async function spend(page: Page, amount: number) {
  await openAdd(page)
  await type(page, String(amount))
  await choice(page, "Shopping").click()
  await press(page, `Save ${inRupees(amount)}`)
  await expect(add(page)).toBeHidden()
}

const out = (name: string, rupees: number, startsOn: `2026-12-${number}`, account: string) =>
  itemRow(name, {
    ...{ amount: rupees * 100, accountId: idOf(account), startsOn },
    ...{ categoryId: categoryOf("Bills").id },
    rule: { repeats: "month", every: 1, day: Number(startsOn.slice(8)) },
  })
const takes = { label: "subscription", categoryId: categoryOf("Subscriptions").id } as const

test.beforeEach(async () => {
  await insertMoney(state, {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank", { colour: "blue" }),
      accountRow("Second bank", { colour: "teal", position: 1 }),
      accountRow("Savings", { typeId: typeOf("Savings").id, colour: "indigo", position: 2 }),
      accountRow("Laptop loan", { typeId: typeOf("Loan").id, colour: "clay", position: 3 }),
      { ...personRow("Ravi"), position: 4 },
    ],
    balanceChecks: [
      checkRow("Main bank", has.bank * 100),
      checkRow("Second bank", has.second * 100),
      checkRow("Savings", 20_000_00),
      checkRow("Laptop loan", 0),
      checkRow("Ravi", 0),
    ],
    items: [
      itemRow("Salary", {
        ...{ entryKind: "in", label: "income", isMainIncome: true, amount: 80_000_00 },
        ...{ categoryId: categoryOf("Salary").id, startsOn: "2027-01-01" },
        rule: { repeats: "month", every: 1, day: 1 },
      }),
      out("Phone", planned.phone, "2026-12-26", "Second bank"),
      out("Rent", planned.rent, "2026-12-28", "Main bank"),
      { ...out("Films", planned.films, "2026-12-29", "Main bank"), ...takes, tracksUse: true },
      {
        ...out("Music", planned.music, "2026-12-27", "Main bank"),
        ...takes,
        trialEnds: "2026-12-27",
      },
      {
        ...out("Laptop payment", 500, "2026-12-30", "Main bank"),
        ...{ entryKind: "move", label: "loan", categoryId: null, rateBps: 1000 },
        ...{ toAccountId: idOf("Laptop loan"), seriesId: idOf("Laptop loan") },
      },
    ],
    usage: (["2026-12-14", "2026-12-07", "2026-11-30"] as const).map((week) =>
      useRow("Films", week, 0),
    ),
  })
  await changeSettings(state, { tracking_since: "2026-12-24", cushion: cushion * 100 })
})

test("a month is steered, and safe to spend follows every step", async ({ page, isMobile }) => {
  test.setTimeout(150_000)
  const { phone, music, rent, films } = planned
  let safe = has.bank + has.second - phone - music - rent - films - cushion
  await safeIs(page, safe)

  // A budget only watches.
  await page.goto("/money/plan")
  await press(page, /^Monthly budget/)
  await field(page, "Amount").fill("60000")
  await press(page, "Save budget")
  await expect(part(page, "Budgets")).toContainText("₹60,000")
  await safeIs(page, safe)

  // A goal takes nothing by itself. What is put by leaves what can be spent.
  await page.goto("/money/plan")
  await press(page, "New goal")
  await field(page, "Saving for").fill("Goa trip")
  await field(page, "How much").fill("10000")
  await press(page, "Save goal")
  const goal = part(page, "Saving for").getByRole("button", { name: /^Goa trip/ })
  await expect(goal).toBeVisible()
  await safeIs(page, safe)
  await page.goto("/money/plan")
  await goal.click()
  await sheet(page, "Goa trip").getByRole("button", { name: "₹1,000", exact: true }).click()
  await expect(page.getByText("₹1,000 saved towards Goa trip")).toBeVisible()
  safe -= 1_000
  await safeIs(page, safe)

  // What a friend owes cannot be spent until it is back.
  await page.goto("/money/plan")
  await press(page, "Add what you lend or borrow")
  await type(page, "3000")
  await press(page, /^To /)
  await add(page).getByRole("button", { name: /^Ravi/ }).click()
  await press(page, "Save ₹3,000")
  await expect(add(page)).toBeHidden()
  await expect(part(page, "Lent and borrowed")).toContainText("Owes you")
  await look(page, "plan-lent")
  await safeIs(page, safe - 3_000)
  await page.goto("/money/plan")
  await part(page, "Lent and borrowed").getByRole("link", { name: /^Ravi/ }).click()
  await expect(page.getByText("Ravi owes you this.")).toBeVisible()
  await look(page, "person")
  await expectNothingSideways(page, isMobile)
  await press(page, "Paid back")
  await press(page, "Save ₹3,000")
  await expect(add(page)).toBeHidden()
  await expect(page.getByText("Nothing is open with Ravi.")).toBeVisible()
  await safeIs(page, safe)

  // A loan costs its payment, and then what is paid on top.
  await page.goto("/settings/accounts")
  await press(page, "New account")
  await page.getByRole("radio", { name: "Loan", exact: true }).click()
  await field(page, "Name").fill("Bike loan")
  await field(page, "Owed now").fill("60000")
  await field(page, "Interest, % a year").fill("12")
  await field(page, "Each month").fill("4000")
  await field(page, "Paid on day").fill("28")
  await page.getByRole("radio", { name: /^Main bank/ }).click()
  await press(page, "Add loan")
  await expect(sheet(page, "New account or card")).toBeHidden()
  safe -= 4_000
  await safeIs(page, safe)
  await page.goto("/money/plan")
  const debt = part(page, "Debt")
  await expect(debt).toContainText("₹60,000 left")
  await look(page, "plan-debt")
  await debt.getByRole("slider").press("ArrowRight")
  await expect(debt.getByRole("status")).toContainText("sooner")
  await look(page, "plan-debt-extra")
  await expectNothingSideways(page, isMobile)
  await press(page, "Make this my plan")
  const plan = sheet(page, "Make this my plan")
  await expect(plan).toContainText(
    `Safe to spend is ${inRupees(safe - 1_000)} then, not ${inRupees(safe)}.`,
  )
  await look(page, "loan-plan")
  await expectNothingSideways(page, isMobile)
  await plan.getByRole("button", { name: "Make this my plan" }).click()
  await expect(plan).toBeHidden()
  safe -= 1_000
  await safeIs(page, safe)

  // One account cannot pay its bill, and another one can.
  await asks(page, "Second bank runs short on Saturday")
  await look(page, "card-account-short")
  await expectNothingSideways(page, isMobile)
  await press(page, "Move money")
  await expect(field(page, "Amount")).toHaveText("₹2,000")
  await look(page, "card-move-money")
  await press(page, "Save ₹2,000")
  await expect(add(page)).toBeHidden()
  await asks(page, "The free trial of Music ends on Sunday")
  expect(await balanceOf(page, "Second bank")).toBe(phone * 100)
  await homeSays(page, safe)

  await look(page, "card-trial")
  await press(page, "Keep it")
  await asks(page, "Films takes ₹499 on Tuesday")
  await homeSays(page, safe)

  // A subscription is cancelled, and that is taken back.
  await look(page, "card-little-used")
  await press(page, "Cancel it")
  await expect(page.getByText("Films ended here. Cancel it with the provider too")).toBeVisible()
  await homeSays(page, safe + films)
  await press(page, "Undo")
  await asks(page, "Films takes ₹499 on Tuesday")
  await homeSays(page, safe)
  await press(page, "Cancel it")
  safe += films
  await homeSays(page, safe)

  await asks(page, "Nothing is owed on Laptop loan any more")
  await look(page, "card-loan-cleared")
  await press(page, "Move the payment")
  await asksNothing(page)
  safe -= 500
  await safeIs(page, safe)

  // Too much is spent, and that is asked once until it has grown by a tenth of the cushion.
  await spend(page, safe + 2_000)
  await asks(page, "Short of your cushion on Monday")
  await expect(stack(page)).toContainText("₹2,000 below the ₹10,000 that you keep")
  await homeIsShort(page, 2_000)
  await look(page, "card-cushion")
  await expectNothingSideways(page, isMobile)
  await press(page, "See the bills")
  await expect(page.getByRole("slider")).toHaveAttribute("aria-valuetext", /^Monday 28 December/)
  await press(page, "Back to today")
  await press(page, "Got it")
  await asksNothing(page)
  await spend(page, 999)
  await asksNothing(page)
  await spend(page, 1)
  await asks(page, "Short of your cushion on Monday")
  await expect(stack(page)).toContainText("₹3,000 below")
  await homeIsShort(page, 3_000)

  await page.reload()
  await asks(page, "Short of your cushion on Monday")
})
