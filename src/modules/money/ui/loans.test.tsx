import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { safeToSpend, timelineContracts } from "@/modules/timeline/domain"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  amountIs,
  balance,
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
import { type MoveToLoanInput, moneyContracts } from "../domain"
import { AccountScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./move-to-loan-sheet"
import "./one-account"

/* Christmas Day 2026. ₹60,000 in the bank, ₹20,000 on the card, and a loan paid on 5 January. */
const payment = itemRow("Bike payment", {
  ...({ entryKind: "move", label: "loan", toAccountId: idOf("Bike loan") } as const),
  ...{ seriesId: idOf("Bike loan"), amount: 4_000_00, rateBps: 1_200, startsOn: "2027-01-05" },
  categoryId: null,
})
const accounts = [
  accountRow("Main bank"),
  cardRow("Everyday card", { position: 1 }),
  accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
]
const balanceChecks = [
  checkRow("Main bank", 60_000_00),
  checkRow("Everyday card", -20_000_00),
  checkRow("Bike loan", -90_000_00),
]
const inside = { accounts, balanceChecks, items: [payment] }
screenForEach(inside)

const { pathname } = window.location
const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const part = (name: string) => page.getByRole("region", { name, exact: true })
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name))).toMatch(text)
const show = async (name: string) => {
  window.history.replaceState(null, "", `${pathname}?id=${idOf(name)}`)
  open(
    <WithAddress>
      <AccountScreen />
    </WithAddress>,
  )
  await expect.element(part("Six months")).toBeVisible()
}

describe("the page of a loan", () => {
  it("says when it is gone, what that costs, and what is paid next", async () => {
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*5 Jan/)
    await partSays("Paying it off", /Leaves Main bank\s*₹4,000/)
    await partSays("Paying it off", /Interest until then\s*₹[\d,]+/)
    await partSays("Paying it off", /Gone in \w+ \d{4}\./)
  })

  it("names a payment of today while it is open, and never more than is owed", async () => {
    await putBehind({
      ...inside,
      balanceChecks: [...balanceChecks.slice(0, 2), checkRow("Bike loan", -1_500_00)],
      items: [
        { ...payment, startsOn: "2026-12-25", rule: { repeats: "month", every: 1, day: 25 } },
      ],
    })
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*25 Dec/)
    // With five days of interest, and not the ₹4,000 that are planned.
    await partSays("Paying it off", /Leaves Main bank\s*₹1,502\.47/)
  })

  it("names a payment of today that only covers what the loan gives today", async () => {
    await putBehind({
      ...inside,
      balanceChecks: [...balanceChecks.slice(0, 2), checkRow("Bike loan", 0)],
      items: [
        { ...payment, startsOn: "2026-12-25", rule: { repeats: "month", every: 1, day: 25 } },
        itemRow("Top up", {
          ...({ entryKind: "move", label: "move", categoryId: null } as const),
          ...{ accountId: idOf("Bike loan"), toAccountId: idOf("Main bank"), amount: 4_000_00 },
          ...{ startsOn: "2026-12-25", rule: { repeats: "once" } },
        }),
      ],
    })
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*25 Dec/)
    await partSays("Paying it off", /Leaves Main bank\s*₹4,000/)
  })

  it("names the account that pays the next one, though another pays those after it", async () => {
    await putBehind({
      ...{ ...inside, accounts: [...accounts, accountRow("Second bank", { position: 3 })] },
      balanceChecks: [...balanceChecks, checkRow("Second bank", 30_000_00)],
      items: [
        { ...payment, endsOn: "2027-01-05" },
        {
          ...{ ...payment, id: idOf("Bike payment later"), startsOn: "2027-02-05" },
          ...{ amount: 5_000_00, accountId: idOf("Second bank") },
        },
      ],
    })
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*5 Jan/)
    await partSays("Paying it off", /Leaves Main bank\s*₹4,000/)
  })

  it("says that it never clears, with the least that would", async () => {
    await putBehind({ ...inside, items: [{ ...payment, amount: 500_00 }] })
    await show("Bike loan")
    await partSays("Paying it off", /it never clears\. ₹[\d,.]+ a month would clear it\./)
    expect(words(part("Paying it off"))).not.toContain("Interest until then")
  })

  it("says that its rate is not known", async () => {
    await putBehind({ ...inside, items: [{ ...payment, rateBps: null }] })
    await show("Bike loan")
    await partSays("Paying it off", "so its interest is counted as nothing.")
    expect(words(part("Paying it off"))).not.toContain("Interest until then")
  })

  it("says that nothing pays it", async () => {
    await putBehind({ ...inside, items: [] })
    await show("Bike loan")
    await partSays("Paying it off", "No monthly payment is planned for it.")
  })

  it("says that no month pays it, also beside a transfer that is planned to it", async () => {
    const once = { rateBps: null, rule: { repeats: "once" }, startsOn: "2027-01-10" } as const
    const transfer = { ...payment, ...once, id: idOf("Transfer"), seriesId: idOf("Transfer") }
    await putBehind({ ...inside, items: [{ ...transfer, label: "move", amount: 5_000_00 }] })
    await show("Bike loan")
    await partSays("Paying it off", "No monthly payment is planned for it.")
    expect(words(part("Paying it off"))).not.toContain("Nothing is planned")
  })

  it("says nothing of how long it takes while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*5 Jan/)
    expect(words(part("Paying it off"))).not.toMatch(/Gone in|never clears|\d,\d/)
  })

  it("says how it is paid off while nothing is owed, as it will be borrowed from again", async () => {
    const gives = itemRow("Loan pays out", {
      ...({ entryKind: "move", label: "move", rule: { repeats: "once" } } as const),
      ...{ accountId: idOf("Bike loan"), toAccountId: idOf("Main bank"), categoryId: null },
      ...{ amount: 20_000_00, startsOn: "2026-12-28" },
    })
    await putBehind({
      ...{ ...inside, items: [payment, gives] },
      balanceChecks: [...balanceChecks.slice(0, 2), checkRow("Bike loan", 0)],
    })
    await show("Bike loan")
    await partSays("Paying it off", /Next payment\s*5 Jan/)
    await partSays("Paying it off", /Gone in June\./)
  })

  it("has nothing to pay off once nothing is owed", async () => {
    await putBehind({
      ...inside,
      balanceChecks: [...balanceChecks.slice(0, 2), checkRow("Bike loan", 0)],
    })
    await show("Bike loan")
    await expect.element(part("Paying it off")).not.toBeInTheDocument()
  })
})

const form = sheet("Move to a loan")
const formSays = (text: string | RegExp) => expect.poll(() => words(form)).toMatch(text)
const typed = (name: string) => form.getByRole("textbox", { name, exact: true })
const loanChoice = (name: string) => form.getByRole("radio", { name, exact: true })
const show20 = async () => {
  await show("Everyday card")
  await press("Move to a loan")
  await expect.element(form).toBeVisible()
}
const store = (name = "Move to a loan") => userEvent.click(form.getByRole("button", { name }))
const safe = async () => safeToSpend((await behind.app.home()).snapshot).amount
const fillNew = async () => {
  await userEvent.fill(typed("Name"), "Card balance")
  await userEvent.fill(typed("Each month"), "2000")
  await userEvent.fill(typed("Interest, % a year"), "14")
  await userEvent.fill(typed("Paid on day"), "7")
}
const asked = () => behind.server.asked(moneyContracts.moveToLoan) as MoveToLoanInput[]

describe("Pay on the page of a loan", () => {
  /** On another device, on the day of today. Then the page of the loan is there as it was. */
  const paidElsewhere = (amount: number) =>
    behind.app.saveEntry({
      ...{ id: idOf("Elsewhere"), version: 0, kind: "move", accountId: idOf("Main bank"), amount },
      ...{ toAccountId: idOf("Bike loan"), date: "2026-12-25", note: "", categoryId: null },
      ...{ beforeCheck: false, toBeforeCheck: false, notFor: [payment.id] },
    })

  it("shows the new amount when some was paid elsewhere, and stores that one", async () => {
    await show("Bike loan")
    await press("Pay")
    await amountIs("₹4,000")
    await paidElsewhere(88_000_00)
    await press("Save ₹4,000")
    await expect
      .poll(() => words(sheet("Add")))
      .toMatch(/Something else is open by now\. Look at the amount and save it again\./)
    await amountIs("₹2,000")
    expect(await balance("Bike loan")).toBe(-2_000_00)
    await press("Save ₹2,000")
    await gone()
    expect(await balance("Bike loan")).toBe(0)
  })

  it("keeps the new amount hidden while amounts are, and stores it", async () => {
    setPreferences({ hidden: true })
    await show("Bike loan")
    await press("Pay")
    await expect.element(button("Save entry")).toBeEnabled()
    await paidElsewhere(88_000_00)
    await press("Save entry")
    await expect.poll(() => words(sheet("Add"))).toMatch(/Something else is open by now\./)
    await expect.element(button("Save entry")).toBeEnabled()
    expect(words(sheet("Add"))).not.toMatch(/₹[\d,]*\d/)
    await press("Save entry")
    await gone()
    expect(await balance("Bike loan")).toBe(0)
  })
})

describe("Move to a loan", () => {
  it("puts all that the card owes on a new loan, and only its payment then counts", async () => {
    await show20()
    await expect.element(typed("Amount to move")).toHaveValue("20,000")
    await formSays("No money moves. It is no income and no spending.")
    await fillNew()
    await formSays(/Everyday card owes ₹0 then/)
    // 60,000 less 10,000 of cushion, 20,000 on the card and 4,000 for the bike.
    expect(await safe()).toBe(26_000_00)
    await store()
    await gone("Move to a loan")
    expect(message()).toBe("₹20,000 moved from Everyday card to Card balance")
    expect(await balance("Everyday card")).toBe(0)
    expect(await balance("Card balance")).toBe(-20_000_00)
    expect(await safe()).toBe(44_000_00)
    await expect
      .element(page.getByRole("button", { name: "Move to a loan" }))
      .not.toBeInTheDocument()
  })

  it("puts a part on a loan that is there", async () => {
    await show20()
    await userEvent.click(loanChoice("Bike loan"))
    await userEvent.fill(typed("Amount to move"), "5000")
    await formSays(/Everyday card owes ₹15,000 then, and Bike loan ₹95,000/)
    // Another transfer that is planned to the loan counts as well, so this does not say "only".
    await formSays("Safe to spend counts the monthly payment of Bike loan, not all that it owes.")
    await expect.element(typed("Name")).not.toBeInTheDocument()
    await store()
    await gone("Move to a loan")
    expect(await balance("Bike loan")).toBe(-95_000_00)
    expect(asked().at(-1)?.newLoan).toBeNull()
  })

  it("says what is wrong at its field, and sends nothing", async () => {
    await show20()
    await userEvent.fill(typed("Amount to move"), "20001")
    await store()
    await formSays("That is more than the card owes.")
    await formSays("Give it a name.")
    expect(asked()).toHaveLength(0)
  })

  it("is not offered for a card that owes nothing", async () => {
    await putBehind({
      ...inside,
      balanceChecks: [
        ...balanceChecks.filter(({ id }) => id !== checkRow("Everyday card", 0).id),
        checkRow("Everyday card", 0),
      ],
    })
    await show("Everyday card")
    await partSays("This card bill", "Bill so far")
    await expect
      .element(page.getByRole("button", { name: "Move to a loan" }))
      .not.toBeInTheDocument()
  })

  it("takes a type for loans, and says so when there is none", async () => {
    await putBehind({
      ...inside,
      accountTypes: startTypes.filter(({ id }) => id !== typeOf("Loan").id),
      ...{ accounts: accounts.slice(0, 2), balanceChecks: balanceChecks.slice(0, 2), items: [] },
    })
    await show20()
    await formSays("Add a type for loans first")
  })

  it("follows what the card owes by now, and keeps what was typed", async () => {
    await show20()
    await fillNew()
    // A part was moved on another device.
    await behind.app.moveToLoan({
      ...{ id: crypto.randomUUID(), cardId: idOf("Everyday card"), loanId: idOf("Bike loan") },
      ...{ amount: 8_000_00, newLoan: null },
    })
    await store()
    await formSays("That is more than the card owes.")
    await expect.element(typed("Amount to move")).toHaveValue("12,000")
    await expect.element(typed("Name")).toHaveValue("Card balance")
    await store()
    await gone("Move to a loan")
    expect(await balance("Card balance")).toBe(-12_000_00)
  })

  it("is stored once when the answer is lost", async () => {
    await show20()
    await fillNew()
    const { app, server } = behind
    server.on(moneyContracts.moveToLoan, async (input) => {
      await app.moveToLoan(input)
      throw new TypeError("no answer")
    })
    await store()
    await formSays("The last try may have worked.")
    await formSays(/Everyday card owes ₹0 then/)
    server.on(moneyContracts.moveToLoan, (input) => app.moveToLoan(input))
    await store("Try again")
    await gone("Move to a loan")
    expect(await balance("Card balance")).toBe(-20_000_00)
    expect(await balance("Everyday card")).toBe(0)
  })

  it("shows nothing old when the lists cannot be read again", async () => {
    await show20()
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Busy just now."))
    await behind.client.invalidateQueries()
    await expect.poll(() => document.body.textContent).toContain("Busy just now.")
    expect(document.body.textContent).not.toContain("owes")
  })

  it("shows no amount while they are hidden", async () => {
    setPreferences({ hidden: true })
    await show20()
    expect(words(form)).not.toMatch(/\d,\d/)
  })
})

it("the page still opens when the figures cannot be read", async () => {
  behind.server.on(timelineContracts.home, () => refuse("rule", "Busy just now."))
  await show("Bike loan")
  await partSays("Paying it off", "Busy just now.")
})
