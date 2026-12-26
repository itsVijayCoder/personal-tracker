import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { categoryOf, idOf } from "../../../../tests/fixtures/lists"
import {
  amount,
  amountIs,
  balance,
  behind,
  button,
  effect,
  field,
  gone,
  message,
  pick,
  press,
  saved,
  screenForEach,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"

screenForEach()

const choose = async (side: "From" | "To", name: string) => {
  await press(new RegExp(`^${side} `))
  await userEvent.click(
    page
      .getByRole("group", { name: side, exact: true })
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .first(),
  )
}

describe("a transfer", () => {
  it.each([
    ["Everyday card", "Everyday card bill paid"],
    ["Cash", "Cash withdrawn"],
    ["Savings", "To Savings"],
    ["Bike loan", "Bike loan payment"],
    ["Ravi", "Lent to Ravi"],
  ])("to %s is called after what it means", async (name, called) => {
    await start("move")
    await type("200")
    await expect.element(button("Choose where it goes")).toBeDisabled()
    const before = (await balance(name)) ?? 0
    await choose("To", name)
    await press("Save ₹200")
    await gone()
    expect(message()).toBe(`₹200 moved. ${called}`)
    expect(await balance(name)).toBe(before + 200_00)
    expect(await balance("Main bank")).toBe(31_021_00)
  })

  it("from a friend gives back what they owe", async () => {
    await start("move")
    await type("800")
    await choose("To", "Ravi")
    await press("Swap from and to")
    await expect.element(button("From Ravi owes you ₹800")).toBeVisible()
    await expect
      .element(effect())
      .toHaveTextContent("This settles it with Ravi. Safe to spend: ₹20,720.")
    await press("Save ₹800")
    await gone()
    expect(message()).toBe("₹800 moved. From Ravi")
    expect(await balance("Ravi")).toBe(0)
    expect(await balance("Main bank")).toBe(32_021_00)
  })

  it("never offers one account on both sides", async () => {
    await start("move")
    await press(/^To /)
    const to = page.getByRole("group", { name: "To", exact: true })
    await expect.element(to.getByRole("button", { name: /^Cash/ })).toBeVisible()
    await expect.element(to.getByRole("button", { name: /^Main bank/ })).not.toBeInTheDocument()
  })

  it("gives the focus back to the side that was chosen", async () => {
    await start("move")
    await press(/^To /)
    const cash = page.getByRole("group", { name: "To", exact: true }).getByRole("button").nth(1)
    ;(cash.element() as HTMLElement).focus()
    await userEvent.keyboard("{Enter}")
    await expect.poll(() => document.activeElement?.textContent).toMatch(/^To Cash/)
  })
})

describe("a shortcut", () => {
  it("pays what is owed on a card", async () => {
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    await expect.element(effect()).toHaveTextContent("Not new spending.")
    await press("Save ₹1,801")
    await gone()
    expect(await balance("Everyday card")).toBe(0)
  })

  it("lends to somebody new, who is added and chosen", async () => {
    await start("move")
    await type("1370")
    await press("Lend")
    await press("New person")
    await expect.poll(() => document.activeElement).toBe(field("Their name").element())
    await userEvent.keyboard("Meena{Enter}")
    await expect.element(button("To Meena nothing open")).toBeVisible()
    await amountIs("₹1,370")
    await press("Save ₹1,370")
    await gone()
    expect(message()).toBe("₹1,370 moved. Lent to Meena")
    expect(await balance("Meena")).toBe(1_370_00)
  })

  it("chooses somebody who is there already instead of adding them again", async () => {
    await start("move")
    await press("Lend")
    await press("New person")
    await userEvent.fill(field("Their name"), " ravi ")
    await userEvent.keyboard("{Enter}")
    await expect.element(button(/^To Ravi/)).toBeVisible()
    expect((await behind.app.lists()).people).toHaveLength(1)
  })
})

describe("something that will be paid back", () => {
  it("is no spending, and is open with the friend, with its category kept", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Payback No")
    await userEvent.click(page.getByRole("switch", { name: "Someone will pay me back" }))
    await expect.element(button("Choose who pays you back")).toBeDisabled()
    await press("Ravi")
    await expect.element(button("Payback Ravi pays back")).toBeVisible()
    await expect
      .element(effect())
      .toHaveTextContent("Ravi will owe you ₹1,370. Safe to spend: ₹19,350.")
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 to get back from Ravi")
    expect(saved()).toMatchObject([
      { kind: "move", toAccountId: idOf("Ravi"), categoryId: categoryOf("Food").id },
    ])
    expect(await balance("Ravi")).toBe(1_370_00)
  })

  it("is asked only of an expense, and nobody pays one", async () => {
    await start()
    await press(/^Paid with/)
    const payers = page.getByRole("group", { name: "Paid with", exact: true })
    await expect.element(payers).not.toHaveTextContent("Ravi")
    await userEvent.click(page.getByRole("radio", { name: "Income" }))
    await expect.element(button(/^Payback/)).not.toBeInTheDocument()
  })
})

describe("while amounts are hidden", () => {
  it("a shortcut fills in what nobody can read, and a key starts afresh", async () => {
    setPreferences({ hidden: true })
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹••••hidden")
    await expect.element(button("Save entry")).toBeEnabled()
    expect(document.body.textContent).not.toMatch(/1,?801|31,?221|800/)
    await type("5")
    await amountIs("₹5")
    await expect.element(button("Save ₹5")).toBeEnabled()
    expect(amount.element().textContent).not.toContain("1801")
  })
})
