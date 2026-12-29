import type { Locator, Page } from "@playwright/test"
import { button, choice, field } from "../helpers/add-screen"
import { ageChecks } from "../helpers/database"
import { addAccounts, insertStartLists, readLists } from "../helpers/lists"
import { expect, test } from "../helpers/story"

/* The story of this milestone: a day of money, with a finger and then with the keys alone. */

const state = process.env.E2E_STATE ?? ""

/** What somebody does with the app. It counts each tap and each key. */
interface Hands {
  press: (what: Locator) => Promise<void>
  type: (digits: string) => Promise<void>
  actions: () => number
}

function finger(page: Page): Hands {
  let done = 0
  const press = async (what: Locator) => {
    done += 1
    await what.click()
  }
  return {
    press,
    type: async (digits) => {
      for (const digit of digits) await press(button(page, digit))
    },
    actions: () => done,
  }
}

/** Never touches the mouse, and gets nowhere that Tab and the arrows do not lead. */
function keys(page: Page): Hands {
  let done = 0
  const hit = async (key: string) => {
    done += 1
    await page.keyboard.press(key)
  }
  const isThere = (what: Locator) =>
    what.evaluate(
      (element) => element === document.activeElement || element.contains(document.activeElement),
    )
  const reach = async (what: Locator, isChoice = false) => {
    await expect(what).toBeVisible()
    for (let tries = 0; tries < 80; tries += 1) {
      if (await isThere(what)) return
      const isInGroup =
        isChoice &&
        (await what.evaluate((element) => {
          const group = element.closest("[role=radiogroup]")
          return group !== null && group.contains(document.activeElement)
        }))
      await hit(isInGroup ? "ArrowRight" : "Tab")
    }
    throw new Error("the keys do not lead there")
  }
  return {
    press: async (what) => {
      const isChoice = (await what.getAttribute("role")) === "radio"
      await reach(what, isChoice)
      // The arrows have chosen it already.
      if (!isChoice || (await what.getAttribute("aria-checked")) !== "true")
        await hit(isChoice ? "Space" : "Enter")
    },
    type: async (digits) => {
      await reach(field(page, "Amount"))
      for (const digit of digits) await hit(digit)
    },
    actions: () => done,
  }
}

/** The books that this test keeps by itself, in rupees. */
const opening = {
  "Main bank": 31_221,
  "Second bank": 8_500,
  "Everyday card": -1_801,
  "Online card": -1_160,
  Cash: 1_340,
  "Travel wallet": 300,
  Savings: 44_500,
  "Personal loan": -2_10_000,
}
type Books = Record<string, number>
/** Moves money in the books. What is not in them is a shop or an employer. */
const post = (books: Books, amount: number, from: string | null, to: string | null): Books => ({
  ...books,
  ...(from !== null && { [from]: (books[from] ?? 0) - amount }),
  ...(to !== null && { [to]: (books[to] ?? 0) + amount }),
})

const held = async (page: Page): Promise<Books> => {
  const { accounts, people } = await readLists(page)
  return Object.fromEntries([...accounts, ...people].map((one) => [one.name, one.balance / 100]))
}

for (const [how, handsOn] of [
  ["a finger", finger],
  ["the keys alone", keys],
] as const) {
  test(`a day of money with ${how}`, async ({ page }) => {
    test.slow()
    await addAccounts(page, await insertStartLists(state))
    await ageChecks(state)
    await page.goto("/money")
    const hands = handsOn(page)
    let books: Books = opening
    expect(await held(page)).toEqual(books)

    const plus = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Add", exact: true })
    const add = page.getByRole("dialog", { name: "Add", exact: true })
    const open = async (kind: "Expense" | "Income" | "Transfer") => {
      await hands.press(plus)
      await expect(field(page, "Amount")).toBeVisible()
      if (kind !== "Expense") await hands.press(choice(page, kind))
    }
    const usingAccount = async (word: "Paid with" | "Into", name: string) => {
      if (await button(page, `${word} ${name}`).isVisible()) return
      await hands.press(button(page, new RegExp(`^${word} `)))
      const all = page.getByRole("group", { name: word, exact: true })
      await hands.press(all.getByRole("button", { name: new RegExp(`^${name}`) }))
      await expect(button(page, `${word} ${name}`)).toBeVisible()
    }
    /** Saves what is there, and holds every balance against the books. */
    const save = async (amount: string, after: Books) => {
      await hands.press(button(page, `Save ₹${amount}`))
      await expect(add).toBeHidden()
      expect(await held(page)).toEqual(after)
      books = after
    }

    // Salary in.
    await open("Income")
    await hands.type("48000")
    await hands.press(choice(page, "Salary"))
    await usingAccount("Into", "Main bank")
    await save("48,000", post(books, 48_000, null, "Main bank"))

    // Lunch by card.
    await open("Expense")
    await hands.type("570")
    await hands.press(choice(page, "Food"))
    await usingAccount("Paid with", "Everyday card")
    await save("570", post(books, 570, "Everyday card", null))

    // Cash taken out.
    await open("Transfer")
    await hands.type("2000")
    await hands.press(button(page, "Take out cash"))
    await expect(button(page, /^To Cash/)).toBeVisible()
    await save("2,000", post(books, 2_000, "Main bank", "Cash"))

    // Tea in cash.
    await open("Expense")
    await hands.type("30")
    await hands.press(choice(page, "Food"))
    await usingAccount("Paid with", "Cash")
    await save("30", post(books, 30, "Cash", null))

    // A refund, which goes back to the card.
    await open("Income")
    await hands.type("400")
    await hands.press(choice(page, "Refund"))
    await hands.press(button(page, "Shopping"))
    await usingAccount("Into", "Everyday card")
    await save("400", post(books, 400, null, "Everyday card"))

    // The share of a friend, paid for them.
    await open("Expense")
    await hands.type("350")
    await hands.press(choice(page, "Food"))
    await usingAccount("Paid with", "Everyday card")
    await hands.press(button(page, /^Repeat, payback/))
    await hands.press(page.getByRole("switch", { name: "Someone will pay me back" }))
    const friends = page.getByRole("group", { name: "Who pays it back" })
    await hands.press(friends.getByRole("button", { name: "New" }))
    await expect(field(page, "Their name")).toBeFocused()
    await page.keyboard.type("Ravi")
    await page.keyboard.press("Enter")
    await expect(button(page, /^Repeat, payback Ravi/)).toBeVisible()
    await save("350", post(books, 350, "Everyday card", "Ravi"))

    // The card is paid. 1,801 and 570 and 350, less the 400 that came back.
    await open("Transfer")
    await hands.press(button(page, "Pay Everyday card"))
    await expect(field(page, "Amount")).toHaveText("₹2,321")
    await save("2,321", post(books, 2_321, "Main bank", "Everyday card"))
    expect(books["Everyday card"]).toBe(0)

    // A normal expense, from the page to the page.
    const [before, started] = [hands.actions(), performance.now()]
    await open("Expense")
    await hands.type("120")
    await hands.press(choice(page, "Travel"))
    await hands.press(button(page, "Save ₹120"))
    await expect(add).toBeHidden()
    expect(performance.now() - started, "milliseconds for an expense").toBeLessThan(10_000)
    if (how === "a finger") expect(hands.actions() - before).toBeLessThanOrEqual(6)
    // Nobody said how it was paid, so it is told by what it took.
    const now = await held(page)
    const payer = Object.keys(books).find((name) => now[name] !== books[name]) ?? "nobody"
    books = post(books, 120, payer, null)
    expect(now).toEqual(books)

    // The day as the list tells it. What a friend owes, and what was only moved, is not spent.
    await hands.press(page.getByRole("link", { name: "All entries" }))
    const day = page.getByRole("region", { name: "Today" })
    await expect(day).toContainText(`+₹48,000, ₹${String(570 + 30 + 120 - 400)} spent`)
    await expect(day.getByRole("listitem")).toHaveCount(8)

    const change = page.getByRole("dialog", { name: "Change entry" })
    const undo = async () => {
      // `change` loses its name as it closes. Until the panel is gone, Tab goes round inside it.
      await expect(page.locator("[data-slot=drawer-popup]")).toHaveCount(0)
      await hands.press(button(page, "Undo"))
      await expect.poll(() => held(page)).toEqual(books)
    }
    // The tea was 35, on second thoughts.
    await hands.press(day.getByRole("button", { name: "Food Cash ₹30" }))
    await expect(change).toBeVisible()
    await hands.press(button(page, "Delete last"))
    await hands.type("5")
    await hands.press(button(page, "Save changes"))
    await expect(change).toBeHidden()
    expect(await held(page)).toEqual(post(books, 5, "Cash", null))
    await undo()

    // Lunch was not theirs to pay, and then it was.
    await hands.press(day.getByRole("button", { name: "Food Everyday card ₹570" }))
    await expect(change).toBeVisible()
    await hands.press(button(page, "Delete"))
    await expect(change).toBeHidden()
    expect(await held(page)).toEqual(post(books, 570, null, "Everyday card"))
    await undo()
    await expect(day.getByRole("listitem")).toHaveCount(8)
  })
}
