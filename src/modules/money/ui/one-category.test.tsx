import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import {
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  behind,
  field,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyContracts } from "../domain"
import { CategoryScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./one-category"

/* Christmas Day 2026, known since 1 September. */
const start = "2026-09-01"
const food = categoryOf("Food")
const lunch = categoryRow("Lunch", { parentId: food.id })
const behindIt = {
  categories: [...startCategories, lunch],
  balanceChecks: [
    ...["Main bank", "Everyday card", "Cash", "Bike loan", "Savings", "Ravi"].map((name) =>
      checkRow(name, 0, { date: start }),
    ),
  ],
  transactions: [
    entryRow("Lunch", {
      ...{ note: "Lunch", amount: 240_00, categoryId: lunch.id, date: "2026-12-25" },
    }),
    entryRow("Shop", { note: "Shop", amount: 760_00, categoryId: food.id, date: "2026-12-19" }),
    entryRow("Dinner", { note: "Dinner", amount: 560_00, categoryId: food.id, date: "2026-11-05" }),
    entryRow("Sent back", {
      ...{ kind: "back", note: "Sent back", amount: 900_00, categoryId: food.id },
      date: "2026-10-05",
    }),
  ],
  settings: [
    settingsRow({
      ...{ trackingSince: start, payAccountId: idOf("Main bank") },
      incomeAccountId: idOf("Main bank"),
    }),
  ],
}

screenForEach(behindIt)
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

const part = (name: string) => page.getByRole("region", { name, exact: true })
const words = (element: Element | null) => (element?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) => expect.poll(() => words(document.body)).toMatch(text)
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name).query())).toMatch(text)
const month = (name: RegExp) => page.getByRole("radio", { name })
const draw = (search: string) => {
  window.history.replaceState(null, "", `${pathname}${search}`)
  open(
    <WithAddress>
      <CategoryScreen />
    </WithAddress>,
  )
}
const show = async (more = "", id = food.id) => {
  draw(`?id=${id}${more}`)
  await expect.element(page.getByRole("heading", { name: "Food", level: 1 })).toBeVisible()
  await expect.element(month(/^December/)).toBeVisible()
}

describe("one category", () => {
  it("has this month, what is inside it, and its entries", async () => {
    await show()
    await says(/Food₹1,000₹?[\d,]*this month/)
    expect(document.title).toBe("Food · Personal tracker")
    await expect.element(month(/^December, ₹1,000/)).toBeChecked()
    await partSays("Inside Food", /Everything else₹760Lunch₹240/)
    await partSays("Entries", /^Entries2/)
    await partSays("Entries", /Lunch ?Food, today, Main bank₹240/)
  })

  it("shows another month with all that belongs to it", async () => {
    await show()
    await userEvent.click(month(/^November/))
    await says(/₹560₹?[\d,]*in November/)
    await partSays("Inside Food", /Everything else₹560/)
    await partSays("Entries", /^Entries1.*Dinner/)
  })

  it("opens on the month that the address asks for, also from long ago", async () => {
    await show("&month=2026-11-01")
    await expect.element(month(/^November/)).toBeChecked()
    await says("in November")
    window.history.replaceState(null, "", `${pathname}?id=${food.id}&month=2026-03-01`)
    await expect.element(month(/^March/)).toBeChecked()
    await expect.element(month(/^December,/)).not.toBeInTheDocument()
    await says("Not known in March")
  })

  it("says that more came back, and what nobody knows", async () => {
    await show()
    await userEvent.click(month(/^October/))
    await says(/−₹900₹?[−\d,]*in October/)
    await userEvent.click(month(/^August, Not known/))
    await says("Not known in August")
    await partSays("Entries", "Nothing in this month.")
  })

  it("a smaller one leads to the one it is in", async () => {
    await show("", lunch.id)
    await says("₹1,000")
  })

  it("is changed from here", async () => {
    await show()
    await press("Edit this category")
    await expect.element(sheet("Edit category")).toBeVisible()
    await expect.element(field("Name")).toHaveValue("Food")
  })

  it("of income has what came in", async () => {
    const salary = categoryOf("Salary")
    await putBehind({
      ...behindIt,
      transactions: [
        entryRow("Pay", { kind: "in", note: "Pay", amount: 80_000_00, categoryId: salary.id }),
      ],
    })
    draw(`?id=${salary.id}`)
    await says(/₹80,000₹?[\d,]*this month/)
    await expect.element(part("Inside Salary")).not.toBeInTheDocument()
  })

  it("lists a salary that came before the day it is due", async () => {
    const salary = categoryOf("Salary")
    await putBehind({
      ...behindIt,
      items: [
        itemRow("Pay", {
          ...{ entryKind: "in", label: "income", isMainIncome: true, startsOn: "2026-12-28" },
          rule: { repeats: "week", every: 2 },
        }),
      ],
      settlements: [settlementRow("Pay", "2026-12-28")],
      transactions: [
        entryRow("Pay paid 2026-12-28", {
          ...{ kind: "in", note: "Pay", amount: 40_000_00, date: "2026-12-24" },
          ...{ categoryId: salary.id, itemId: idOf("Pay") },
        }),
      ],
    })
    draw(`?id=${salary.id}`)
    await partSays("Entries", /^Entries1.*Pay.*₹40,000/)
  })

  it.each(["", `?id=${idOf("nothing")}`])("says so when there is none (%s)", async (search) => {
    draw(search)
    await says("This category is not there.")
    await expect
      .element(page.getByRole("link", { name: "See all categories" }))
      .toHaveAttribute("href", "/settings/categories")
  })

  it("says why it cannot be read, and tries again", async () => {
    behind.server.on(moneyContracts.category, () => refuse("busy", "The app is busy."))
    draw(`?id=${food.id}`)
    await says("The app is busy.")
    behind.server.on(moneyContracts.category, (input) => behind.app.oneCategory(input))
    await press("Try again")
    await says("₹1,000")
  })

  it("gives no amount away while they are hidden", async () => {
    setPreferences({ hidden: true })
    await show()
    await partSays("Entries", "Shop")
    expect(document.body.innerHTML).not.toMatch(/₹\s*(<[^>]*>)*\d/)
  })
})
