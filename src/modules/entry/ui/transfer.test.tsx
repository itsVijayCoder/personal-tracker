import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { closeEntry, openEntry, openEntryToChange, useEntryScreen } from "@/client/stores/entry"
import { useLock } from "@/client/stores/lock"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts as routes, type MoneyLists } from "@/modules/money/domain"
import { type SettleInput, timelineContracts } from "@/modules/timeline/domain"
import { categoryOf, entryRow, goalRow, idOf, itemRow } from "../../../../tests/fixtures/lists"
import { EntryButtons } from "."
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
  open,
  pick,
  press,
  putBehind,
  saved,
  screenForEach,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { device } from "../../../../tests/helpers/show"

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

  it("comes back on no day once it only pays back what was lent on another device", async () => {
    const said = () => effect().element().textContent
    await start("move")
    await type("200")
    await choose("To", "Ravi")
    await press("Paid back No")
    await userEvent.fill(page.getByLabelText("Ravi pays back on"), "2027-01-05")
    await expect.poll(said).toMatch("Ravi pays back on")
    await behind.app.saveEntry({
      ...{ id: idOf("elsewhere"), version: 0, kind: "move", amount: 2_000_00 },
      ...{ accountId: idOf("Ravi"), toAccountId: idOf("Main bank"), categoryId: null },
      ...{ date: "2026-12-25", note: "", beforeCheck: false, toBeforeCheck: false },
    })
    await behind.client.invalidateQueries()
    await expect.poll(said).toMatch("You will owe Ravi ₹1,000.")
    expect(said()).not.toMatch("pays back")
    await press("Save ₹200")
    await gone()
    expect(saved()).toMatchObject([{ toAccountId: idOf("Ravi"), amount: 200_00 }])
    expect(await behind.app.rows("items")).toEqual([])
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

describe("the goal of a transfer", () => {
  const goals = [
    goalRow("Bike", { opening: 0, monthly: 5_000_00 }),
    goalRow("Trip", { position: 1 }),
  ]
  const one = (name: string | RegExp) =>
    page.getByRole("radiogroup", { name: "Goal" }).getByRole("radio", { name })
  const pill = button(/^Goal/)

  it("can be said once the money goes into the savings", async () => {
    await putBehind({ goals })
    await start("move")
    await type("1000")
    await expect.element(pill).not.toBeInTheDocument()
    await choose("To", "Savings")
    await expect.element(pill).toHaveAccessibleName("Goal No")
    await userEvent.click(pill)
    await expect.element(one(/^No goal/)).toBeChecked()
    await expect.element(one("Bike ₹0 of ₹50,000")).toBeVisible()
    await userEvent.click(one(/^Bike/))
    await expect.element(pill).toHaveAccessibleName("Goal Bike")
    await expect.poll(() => document.activeElement).toBe(pill.element())
    await press("Save ₹1,000")
    await gone()
    expect(saved()).toMatchObject([{ goalId: idOf("Bike"), amount: 1_000_00 }])
    expect((await behind.app.lists()).goals).toMatchObject([{ holds: 1_000_00 }, { holds: 0 }])
  })

  it("says no more than is known while the goals hold more than there is", async () => {
    await putBehind({ goals: [goalRow("Bike", { opening: 1_000_00 })] })
    await start("move")
    await choose("To", "Savings")
    await userEvent.click(pill)
    await expect.element(one("Bike At most ₹1,000 of ₹50,000")).toBeVisible()
  })

  it("is that of what it pays, and nobody has to say it again", async () => {
    await putBehind({
      goals,
      items: [
        itemRow("To savings", {
          ...({ entryKind: "move", label: "move", toAccountId: idOf("Savings") } as const),
          ...{ amount: 1_000_00, startsOn: "2026-12-25", goalId: idOf("Trip") },
        }),
      ],
    })
    await start("move")
    await type("1000")
    await choose("To", "Savings")
    await expect.element(pill).toHaveAccessibleName("Goal Trip")
    await press("Save ₹1,000")
    await gone()
    const [{ entry } = {}] = behind.server.asked(timelineContracts.settle) as SettleInput[]
    expect(entry).toMatchObject({ goalId: idOf("Trip") })
    expect((await behind.app.lists()).goals).toMatchObject([{ holds: 0 }, { holds: 1_000_00 }])
  })

  it("is left out where nobody saves for anything", async () => {
    await start("move")
    await choose("To", "Savings")
    await expect.element(button(/^To Savings/)).toBeVisible()
    await expect.element(pill).not.toBeInTheDocument()
  })

  it("shows as it is on an entry that is changed, also when it ended", async () => {
    await putBehind({
      goals: [goalRow("Bike", { status: "ended" }), goalRow("Trip", { position: 1 })],
      transactions: [
        entryRow("Put by", {
          ...{ kind: "move", toAccountId: idOf("Savings"), goalId: idOf("Bike") },
        }),
      ],
    })
    open(<EntryButtons />)
    const [stored] = (await behind.app.entries({ show: "all", search: "", amounts: "shown" }))
      .entries
    if (stored === undefined) throw new Error("it is not there")
    openEntryToChange(stored)
    await expect.element(pill).toHaveAccessibleName("Goal Bike")
    await userEvent.click(pill)
    await expect.element(one("Bike Ended")).toBeChecked()
    await userEvent.click(one(/^No goal/))
    await expect.element(pill).toHaveAccessibleName("Goal No")
  })
})

describe("a shortcut", () => {
  it("pays what is owed on a card", async () => {
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    await expect.element(effect()).toHaveTextContent("Pays the bill due Fri, 8 Jan.")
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

describe("the amount of a payment", () => {
  /** The next time the lists are read, the answer waits until it is given here. */
  const holdTheLists = () => {
    let answer: (lists: Response | Promise<MoneyLists>) => void = () => undefined
    const held = new Promise<Response | MoneyLists>((resolve) => (answer = resolve))
    behind.server.on(routes.lists, () => held)
    return {
      refuseIt: () => {
        answer(refuse("rule", "Not now."))
      },
      giveIt: () => {
        answer(behind.app.lists())
      },
    }
  }
  /** Pays something on the card from another device. */
  const payElsewhere = (rupees: number) =>
    behind.app.saveEntry({
      ...{ id: idOf("elsewhere"), version: 0, kind: "move", amount: rupees * 100 },
      ...{ accountId: idOf("Main bank"), toAccountId: idOf("Everyday card"), categoryId: null },
      ...{ date: "2026-12-25", note: "", beforeCheck: false, toBeforeCheck: false },
    })

  it.each(["refused", "answered"])(
    "is not what was owed before the last one, until the lists are %s",
    async (how) => {
      await start("move")
      await press("Pay Everyday card")
      await amountIs("₹1,801")
      const { refuseIt, giveIt } = holdTheLists()
      await press("Save and next")
      await expect.element(effect()).toHaveTextContent("₹1,801 moved. Everyday card bill paid.")
      await press("Pay Everyday card")
      await expect.element(button(/^To Everyday card/)).toBeVisible()
      await amountIs("₹0")
      await expect.element(button("Enter an amount")).toBeDisabled()
      if (how === "refused") {
        refuseIt()
        await expect.element(button("To Everyday card not known now")).toBeVisible()
      } else {
        giveIt()
        await expect.element(button("Pay Everyday card")).not.toBeInTheDocument()
      }
      await amountIs("₹0")
      await expect.element(button("Enter an amount")).toBeDisabled()
      expect(await balance("Everyday card")).toBe(0)
    },
  )

  it("follows what is owed until somebody types another", async () => {
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    await payElsewhere(1_000)
    await behind.client.invalidateQueries()
    await amountIs("₹801")
    await press("Delete last")
    await amountIs("₹80")
    await behind.client.invalidateQueries()
    await amountIs("₹80")
    await press("Save ₹80")
    await gone()
    expect(await balance("Everyday card")).toBe(-721_00)
  })

  it("is empty while nobody knows what is owed, and comes back with the balance", async () => {
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    behind.server.on(routes.lists, () => refuse("rule", "Not now."))
    await behind.client.invalidateQueries()
    await amountIs("₹0")
    await expect.element(button("Enter an amount")).toBeDisabled()
    behind.server.on(routes.lists, () => behind.app.lists())
    await behind.client.invalidateQueries()
    await expect.element(button("Save ₹1,801")).toBeEnabled()
  })

  it("stays as it was sent when no answer came, so that it is paid once", async () => {
    await start("move")
    await press("Pay Everyday card")
    behind.server.on(routes.saveEntry, async (input) => {
      await behind.app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Save ₹1,801")
    await expect.element(button("Pay Everyday card")).not.toBeInTheDocument()
    await amountIs("₹1,801")
    behind.server.on(routes.saveEntry, (input) => behind.app.saveEntry(input))
    await press("Save ₹1,801")
    await gone()
    expect(await balance("Everyday card")).toBe(0)
  })

  /** Sends the payment, which never arrives, and then says that the app cannot be reached. */
  const loseIt = async () => {
    await start("move")
    await press("Pay Everyday card")
    behind.server.on(routes.saveEntry, () => refuse("unavailable", "The app cannot be reached."))
    await press("Save ₹1,801")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    behind.server.on(routes.saveEntry, (input) => behind.app.saveEntry(input))
  }

  it("is what is owed now when the last try turns out not to be stored", async () => {
    await loseIt()
    await payElsewhere(1_000)
    await behind.client.invalidateQueries()
    await expect.element(button("To Everyday card ₹801 owed")).toBeVisible()
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    await press("Save ₹1,801")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The last try was not saved. Check the amount and save it again.")
    await press("Save ₹801")
    await gone()
    expect(await balance("Everyday card")).toBe(0)
  })

  it("stays when it is stored already and a change of it is refused", async () => {
    await start("move")
    await press("Pay Everyday card")
    behind.server.on(routes.saveEntry, async (input) => {
      await behind.app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Save ₹1,801")
    await expect.element(button("Pay Everyday card")).not.toBeInTheDocument()
    await userEvent.fill(field("Note"), "For December")
    behind.server.on(routes.saveEntry, () => refuse("busy", "Try again."))
    await press("Save ₹1,801")
    await expect.element(page.getByRole("alert").first()).toHaveTextContent("Try again.")
    await expect.element(button("Save changes")).toBeEnabled()
    await amountIs("₹1,801")
  })

  it.each(["fails", "arrives", "says signed out"])(
    "does not come back after a sign-out when the question about it %s late",
    async (how) => {
      await loseIt()
      let answer: (response: Response) => void = () => undefined
      behind.server.on(routes.entry, () => new Promise<Response>((tell) => (answer = tell)))
      await press("Save ₹1,801")
      await expect.poll(() => behind.server.asked(routes.entry)).toHaveLength(1)
      closeApp(behind.client, "signed_out")
      useLock.setState(useLock.getInitialState())
      const before = saved().length

      closeEntry()
      openEntry("out")
      await type("180")
      await pick("Food")
      behind.server.on(routes.saveEntry, () => new Promise<Response>(() => undefined))
      await press("Save ₹180")
      answer(
        how === "arrives"
          ? Response.json({ entry: null })
          : how === "fails"
            ? refuse("unavailable", "The app cannot be reached.")
            : refuse("signed_out", "Sign in again."),
      )
      // Long enough for the answer to be read.
      await new Promise((resolve) => setTimeout(resolve, 100))
      const { draft, saving, said } = useEntryScreen.getState()
      expect([draft?.keypad.written, saving, said]).toEqual(["180", true, null])
      expect(saved()).toHaveLength(before + 1)
    },
  )

  it("is not filled in to an entry that is changed, as the balance holds that one already", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Save ₹570")
    await gone()
    const [first] = saved()
    if (first === undefined) throw new Error("nothing was sent")
    const { entry } = await behind.app.entry({ id: first.id })
    if (entry === null) throw new Error("nothing is stored")
    openEntryToChange(entry)
    await userEvent.click(page.getByRole("radio", { name: "Transfer" }))
    await press("Pay Everyday card")
    await expect.element(button(/^To Everyday card/)).toBeVisible()
    await expect.element(button(/^From Main bank/)).toBeVisible()
    await amountIs("₹570")
    await press("Save changes")
    await gone("Change entry")
    expect(await balance("Everyday card")).toBe(-(1_801_00 - 570_00))
  })

  it("is still there while the screen goes away", async () => {
    await device({ "prefers-reduced-motion": "no-preference" })
    await start("move")
    await press("Pay Everyday card")
    await amountIs("₹1,801")
    const seen = new Set<string>()
    const watcher = new MutationObserver(() => {
      const now = amount.query()?.textContent
      if (now !== undefined) seen.add(now)
    })
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true })
    await press("Save ₹1,801")
    await gone()
    watcher.disconnect()
    expect([...seen]).toEqual(["₹1,801"])
  })

  it("follows what is owed again after it was refused", async () => {
    await start("move")
    await press("Pay Everyday card")
    behind.server.on(routes.saveEntry, async () => {
      await payElsewhere(1_000)
      return refuse("rule", "This account is closed.")
    })
    await press("Save ₹1,801")
    await amountIs("₹801")
    await expect.element(button("Save ₹801")).toBeEnabled()
  })
})

describe("something that will be paid back", () => {
  it("is no spending, and is open with the friend, with its category kept", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Repeat, payback No")
    await userEvent.click(page.getByRole("switch", { name: "Someone will pay me back" }))
    await expect.element(button("Choose who pays")).toBeDisabled()
    await press("Ravi")
    await expect.element(button("Repeat, payback Ravi pays back")).toBeVisible()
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
    await expect.element(button(/^Repeat, payback/)).not.toBeInTheDocument()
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
