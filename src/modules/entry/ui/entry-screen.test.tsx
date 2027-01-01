import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { openEntry, useEntryScreen } from "@/client/stores/entry"
import { setPreferences } from "@/components/preferences/preferences"
import { type EntryInput, moneyContracts as routes } from "@/modules/money/domain"
import { timelineContracts } from "@/modules/timeline/domain"
import {
  amount,
  amountIs,
  balance,
  behind,
  button,
  category,
  effect,
  field,
  gone,
  message,
  pick,
  press,
  saved,
  screenForEach,
  sheet,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyServer } from "../../../../tests/helpers/money-server"
import { idOf } from "../../../../tests/fixtures/lists"

screenForEach()

describe("an expense", () => {
  it("takes the amount, a category and Save, and is paid with the usual card", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 saved to Food")
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("is written with the keys of a computer, without a click", async () => {
    await start()
    await expect.poll(() => document.activeElement === amount.element()).toBe(true)
    await userEvent.keyboard("500+7*10")
    await amountIs("₹570")
    await userEvent.fill(field("Note"), "lunch")
    await expect.element(category("Food")).toBeChecked()
    // Enter in the note is done with the note. The next one saves.
    await userEvent.keyboard("{Enter}")
    expect(document.activeElement).toBe(amount.element())
    expect(saved()).toEqual([])
    await userEvent.keyboard("{Enter}")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("says nothing more of the last one once amounts are hidden", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Save and next")
    await expect.element(effect()).toHaveTextContent("₹570 saved to Food.")
    setPreferences({ hidden: true })
    await expect.poll(() => effect().query()?.textContent).not.toContain("570")
  })

  it("names what is missing until it can be saved", async () => {
    await start()
    await expect.element(button("Enter an amount")).toBeDisabled()
    await expect.element(button("Save and next")).toBeDisabled()
    await type("5")
    await expect.element(button("Pick a category")).toBeDisabled()
    await userEvent.keyboard("{Enter}")
    expect(saved()).toEqual([])
    await pick("Food")
    await expect.element(button("Save ₹5")).toBeEnabled()
    await expect.element(button("Save and next")).toBeEnabled()
  })

  it("says before it is saved what is safe to spend then", async () => {
    await start()
    await type("570")
    await expect.element(effect()).toHaveTextContent("")
    await pick("Food")
    // 31,721 less what the card needs, 2,371, and the cushion.
    await expect.element(effect()).toHaveTextContent("Safe to spend: ₹19,350.")
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect
      .element(effect())
      .toHaveTextContent("Cash shows only ₹500. Safe to spend: ₹19,350.")
  })

  it("says so when safe to spend cannot be worked out", async () => {
    await start()
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Not now."))
    await behind.client.invalidateQueries()
    await type("570")
    await pick("Food")
    await expect
      .element(effect())
      .toHaveTextContent("What is safe to spend cannot be worked out now.")
    await expect.element(button("Save ₹570")).toBeEnabled()
  })

  it("can be on another day, paid another way, in a smaller category, with a note", async () => {
    await start()
    await type("80")
    await pick("Food")
    await press("Lunch")
    await userEvent.fill(field("Note"), "With Meena")
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect.element(button("Paid with Cash")).toBeVisible()
    await press(/^When/)
    await press("Thu 24")
    await expect.element(button("When Yesterday")).toBeVisible()
    await press("Save ₹80")
    await gone()
    expect(saved()).toMatchObject([
      {
        kind: "out",
        amount: 80_00,
        accountId: idOf("Cash"),
        categoryId: idOf("Lunch"),
        date: "2026-12-24",
        note: "With Meena",
      },
    ])
    expect(message()).toBe("₹80 saved to Food")
  })

  it("goes back to the whole category when the smaller one is pressed again", async () => {
    await start()
    await pick("Food")
    await press("Lunch")
    await expect.element(button("Lunch")).toHaveAttribute("aria-pressed", "true")
    await expect.element(category("Food")).toBeChecked()
    await press("Lunch")
    await expect.element(button("Lunch")).toHaveAttribute("aria-pressed", "false")
    await expect.element(category("Food")).toBeChecked()
  })
})

it("adds income to the account for it", async () => {
  await start("in")
  await type("5000")
  await expect.element(category("Food")).not.toBeInTheDocument()
  await pick("Salary")
  await expect.element(button("Into Main bank")).toBeVisible()
  await press("Save ₹5,000")
  await gone()
  expect(message()).toBe("₹5,000 added to Main bank")
  expect(await balance("Main bank")).toBe(36_221_00)
})

it("keeps the amount, the note and the day when the kind changes", async () => {
  await start()
  await type("70")
  await userEvent.fill(field("Note"), "Sold a chair")
  await press(/^When/)
  await press("Wed 23")
  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  await amountIs("₹70")
  await expect.element(field("Note")).toHaveValue("Sold a chair")
  await expect.element(button("When 23 Dec")).toBeVisible()
})

it("opens from the buttons on Money, already set", async () => {
  await start()
  await userEvent.keyboard("{Escape}")
  await gone()
  await press("Income")
  await expect.element(page.getByRole("radio", { name: "Income" })).toBeChecked()
  await userEvent.keyboard("{Escape}")
  await gone()
  expect(document.activeElement).toBe(button("Income").element())
  await press("Expense")
  await expect.element(page.getByRole("radio", { name: "Expense" })).toBeChecked()
})

describe("saving", () => {
  it("stores one entry for two quick taps", async () => {
    await start()
    await type("570")
    await pick("Food")
    const save = button("Save ₹570").element() as HTMLElement
    save.click()
    save.click()
    await gone()
    expect(saved()).toHaveLength(1)
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("goes on with the next one, on the same day, paid the same way", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press(/^Paid with/)
    await press(/^Main bank/)
    await press(/^When/)
    await press("Thu 24")
    await press("Save and next")
    await expect.element(effect()).toHaveTextContent("₹570 saved to Food.")
    await amountIs("₹0")
    expect(document.activeElement).toBe(amount.element())
    expect(message()).toBeUndefined()
    await expect.element(button("Paid with Main bank")).toBeVisible()
    await expect.element(button("When Yesterday")).toBeVisible()
    await expect.element(category("Food")).not.toBeChecked()
    await type("30")
    await pick("Travel")
    await press("Save ₹30")
    await gone()
    expect(new Set(saved().map(({ id }) => id)).size).toBe(2)
    expect(await balance("Main bank")).toBe(30_621_00)
  })

  it("keeps everything when the category was hidden on another device meanwhile", async () => {
    await start()
    await type("570")
    await pick("Food")
    await userEvent.fill(field("Note"), "With Meena")
    const food = (await behind.app.lists()).categories.find(({ name }) => name === "Food")
    if (food === undefined) throw new Error("no Food")
    await behind.app.removeCategory({ id: food.id, version: food.version })
    await press("Save ₹570")
    await expect.element(page.getByRole("alert").first()).toBeVisible()
    await amountIs("₹570")
    await expect.element(field("Note")).toHaveValue("With Meena")
    await expect.element(button("Pick a category")).toBeVisible()
    await expect.element(category("Food")).not.toBeInTheDocument()
    expect(message()).toBeUndefined()
    await pick("Groceries")
    await press("Save ₹570")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("keeps everything when the app cannot be reached, and saves it once with another try", async () => {
    await start()
    await type("570")
    await pick("Food")
    // It arrives, but the answer does not.
    behind.server.on(routes.saveEntry, async (input) => {
      await behind.app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Save ₹570")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    behind.server = moneyServer(behind.app)
    await press("Save ₹570")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  /** It arrives and is stored, but the answer does not come back. */
  const loseTheAnswer = async () => {
    const sent: EntryInput[] = []
    behind.server.on(routes.saveEntry, async (input) => {
      sent.push(input)
      await behind.app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Save ₹570")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    behind.server = moneyServer(behind.app)
    return sent
  }

  it("goes on from what was stored when it is changed after a lost answer", async () => {
    await start()
    await type("570")
    await pick("Food")
    await loseTheAnswer()
    await press("Delete last")
    await type("5")
    // Nobody knows yet whether the first one counts, so no figure is said.
    await expect
      .element(effect())
      .toHaveTextContent("The last try may have worked. Try again to be sure.")
    await press("Save ₹575")
    await expect.poll(message).toBe("Entry changed")
    await gone("Change entry")
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 575_00))
  })

  it("does not write over what another device made of it after a lost answer", async () => {
    await start()
    await type("570")
    await pick("Food")
    const sent = await loseTheAnswer()
    const [first] = sent
    if (first === undefined) throw new Error("nothing was sent")
    await behind.app.saveEntry({ ...first, version: 1, amount: 800_00 })
    await type("0")
    await press("Save ₹5,700")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent(
        "This was saved already, and was changed since. You will find it under All entries.",
      )
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 800_00))
  })

  it("opens again with the reason when it was closed before the answer came", async () => {
    await start()
    await type("570")
    await pick("Food")
    let answer: (response: Response) => void = () => undefined
    behind.server.on(routes.saveEntry, () => new Promise<Response>((resolve) => (answer = resolve)))
    await press("Save ₹570")
    await userEvent.keyboard("{Escape}")
    await gone()
    answer(refuse("rule", "This account is closed."))
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("This account is closed.")
    await amountIs("₹570")
  })

  /** Sends ₹570 and closes the screen. Gives back what answers it. */
  const closeBeforeTheAnswer = async () => {
    await start()
    await type("570")
    await pick("Food")
    let answer: (response: Response | Promise<Response>) => void = () => undefined
    let store: () => Promise<Response> = () => Promise.reject(new Error("nothing was sent"))
    behind.server.on(routes.saveEntry, (input) => {
      store = async () => Response.json(await behind.app.saveEntry(input))
      return new Promise<Response>((resolve) => (answer = resolve))
    })
    await press("Save ₹570")
    await userEvent.keyboard("{Escape}")
    await gone()
    return {
      refuseIt: () => {
        answer(refuse("rule", "This account is closed."))
      },
      storeIt: () => {
        answer(store())
      },
    }
  }

  it("does not lose it to the next one that is opened before it is refused", async () => {
    const { refuseIt } = await closeBeforeTheAnswer()
    openEntry("in")
    await amountIs("₹570")
    refuseIt()
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("This account is closed.")
    await amountIs("₹570")
    await expect.element(button("Save ₹570")).toBeEnabled()
  })

  it("goes on with the one that was opened meanwhile, once it is stored", async () => {
    const { storeIt } = await closeBeforeTheAnswer()
    openEntry("in")
    storeIt()
    await expect.element(page.getByRole("radio", { name: "Income" })).toBeChecked()
    await amountIs("₹0")
    expect(message()).toBe("₹570 saved to Food")
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("names no amount when they were hidden before the answer came", async () => {
    const { storeIt } = await closeBeforeTheAnswer()
    setPreferences({ hidden: true })
    storeIt()
    await expect.poll(message).toBe("₹•••• saved to Food")
    setPreferences({ hidden: false })
  })

  it("is not lost to a lock that comes before the answer", async () => {
    await closeBeforeTheAnswer()
    closeApp(behind.client, "locked")
    const { open: isOpen, draft, saving } = useEntryScreen.getState()
    expect([isOpen, draft?.keypad.written, saving]).toEqual([true, "570", false])
  })

  it("shows no old balance when the lists cannot be read again, and fills none in", async () => {
    await start("move")
    await press("Pay Everyday card")
    behind.server.on(routes.lists, () => refuse("rule", "Not now."))
    await press("Save and next")
    await amountIs("₹0")
    await expect.element(button("From Main bank not known now")).toBeVisible()
    await press("Pay Everyday card")
    await expect.element(button("To Everyday card not known now")).toBeVisible()
    await amountIs("₹0")
    await press(/^To/)
    await expect.element(button("Savings not known now")).toBeVisible()
    await expect.element(button(/^Ravi/)).toHaveAccessibleName("Ravi not known now")
  })

  it("is not saved for another day than the one that is typed", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press(/^When/)
    const day = page.getByLabelText("Another day")
    for (const wrong of ["2037-12-26", ""]) {
      await userEvent.fill(day, wrong)
      await expect.element(button("Choose a day")).toBeDisabled()
      await expect.element(button("Save and next")).toBeDisabled()
    }
    await userEvent.fill(day, "2026-12-20")
    await press("Save ₹570")
    await gone()
    expect(saved()).toMatchObject([{ date: "2026-12-20" }])
  })

  it("stays on the day it was started when midnight passes, and says which that is", async () => {
    await start()
    await type("570")
    await pick("Food")
    await expect.element(button("When Today")).toBeVisible()
    behind.app.clock.today = "2026-12-26"
    await behind.client.invalidateQueries()
    await expect.element(button("When Yesterday")).toBeVisible()
    await press("Save ₹570")
    await gone()
    expect(saved()).toMatchObject([{ date: "2026-12-25" }])
  })

  it("can be saved on the day it says when the typing of another one was left", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press(/^When/)
    await userEvent.fill(page.getByLabelText("Another day"), "2037-12-26")
    await press(/^When/)
    await expect.element(button("When Today")).toBeVisible()
    await expect.element(button("Save ₹570")).toBeEnabled()
  })
})

describe("closing", () => {
  it("asks before it throws away an amount", async () => {
    await start()
    await type("570")
    await userEvent.keyboard("{Escape}")
    const asks = sheet("Throw this entry away?")
    await expect.element(asks).toBeVisible()
    await press("Keep writing")
    await gone("Throw this entry away?")
    await amountIs("₹570")
    await userEvent.keyboard("{Escape}")
    await press("Throw it away")
    await gone()
    expect(saved()).toEqual([])
    openEntry()
    await amountIs("₹0")
  })

  it("asks nothing when nothing was typed", async () => {
    await start()
    await pick("Food")
    await userEvent.keyboard("{Escape}")
    await gone()
    openEntry()
    await expect.element(category("Food")).not.toBeChecked()
  })
})

describe("a lock", () => {
  it("keeps what is half-written, and a sign-out does not", async () => {
    await start()
    await type("570")
    closeApp(behind.client, "locked")
    expect(useEntryScreen.getState()).toMatchObject({ open: true })
    expect(useEntryScreen.getState().draft?.keypad.written).toBe("570")
    closeApp(behind.client, "signed_out")
    expect(useEntryScreen.getState()).toMatchObject({ open: false, draft: null })
  })
})

describe("something new halfway", () => {
  it("chooses the new category, and loses nothing", async () => {
    await start()
    await type("570")
    await userEvent.fill(field("Note"), "For the cat")
    await press("New")
    const made = sheet("New category")
    await userEvent.fill(made.getByRole("textbox", { name: "Name" }), "Pets")
    await userEvent.click(made.getByRole("button", { name: "Add category" }))
    await gone("New category")
    await expect.element(category("Pets")).toBeChecked()
    await amountIs("₹570")
    await expect.element(field("Note")).toHaveValue("For the cat")
    // It would lie over Save.
    expect(message()).toBeUndefined()
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 saved to Pets")
  })

  it("chooses the new smaller category", async () => {
    await start()
    await type("20")
    await pick("Food")
    await userEvent.click(button("New").nth(1))
    await userEvent.fill(field("Smaller category"), "Tea")
    await userEvent.keyboard("{Enter}")
    await expect.element(button("Tea")).toHaveAttribute("aria-pressed", "true")
    await press("Save ₹20")
    await gone()
    const tea = (await behind.app.lists()).categories.find(({ name }) => name === "Tea")
    expect(saved()).toMatchObject([{ categoryId: tea?.id }])
  })

  it("says why a smaller category cannot be added", async () => {
    await start()
    await pick("Food")
    await userEvent.click(button("New").nth(1))
    await userEvent.fill(field("Smaller category"), "lunch")
    // The + of the keypad has the same name.
    await userEvent.click(button("Add").first())
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("Two smaller categories have one name.")
    await expect.element(field("Smaller category")).toHaveValue("lunch")
  })

  it("chooses the new account, but not one that nothing can be paid with", async () => {
    await start()
    await type("20")
    await pick("Food")
    const add = async (kind: string, name: string) => {
      await press(/^Paid with/)
      await press("New account or card")
      const made = sheet("New account or card")
      await userEvent.click(made.getByRole("radio", { name: kind, exact: true }))
      await userEvent.fill(made.getByRole("textbox", { name: "Name" }), name)
      return made
    }
    const wallet = await add("Wallet", "Travel wallet")
    await userEvent.fill(wallet.getByRole("textbox", { name: "In it now" }), "300")
    await userEvent.click(wallet.getByRole("button", { name: "Add wallet" }))
    await gone("New account or card")
    await expect.element(button("Paid with Travel wallet")).toBeVisible()
    await amountIs("₹20")
    // Nothing is known of it yet that a figure could rest on, until it is stored.
    await expect.element(effect()).toHaveTextContent("Safe to spend: ₹20,200.")
  })

  it("asks about the balance of a new account, also before the figures know it", async () => {
    await start()
    await type("140")
    await pick("Food")
    // From here on they cannot be read again.
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Not now."))
    await press(/^Paid with/)
    await press("New account or card")
    const made = sheet("New account or card")
    await userEvent.click(made.getByRole("radio", { name: "Wallet", exact: true }))
    await userEvent.fill(made.getByRole("textbox", { name: "Name" }), "Travel wallet")
    await userEvent.fill(made.getByRole("textbox", { name: "In it now" }), "300")
    await userEvent.click(made.getByRole("button", { name: "Add wallet" }))
    await gone("New account or card")
    const question = page.getByRole("radiogroup", { name: "Was this before you checked?" })
    await expect.element(question).toBeVisible()
    await userEvent.click(question.getByRole("radio", { name: "Yes" }))
    await press("Save ₹140")
    await gone()
    expect(await balance("Travel wallet")).toBe(300_00)
  })
})
