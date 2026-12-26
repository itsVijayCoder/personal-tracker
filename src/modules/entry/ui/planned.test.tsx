import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { type EntryKind, moneyContracts } from "@/modules/money/domain"
import { type SaveItemInput, timelineContracts } from "@/modules/timeline/domain"
import { openEntry } from "@/client/stores/entry"
import {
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
  start,
  type,
} from "../../../../tests/helpers/entry-screen"

/* Christmas Day 2026. The main bank holds ₹31,221, and the everyday card owes ₹1,801. */

const planned = () => behind.server.asked(timelineContracts.saveItem) as SaveItemInput[]
const stored = async () => (await behind.app.snapshot()).items.map(({ item }) => item)
const anotherDay = page.getByLabelText("Another day")
const repeats = (name: string) => userEvent.click(category(name))

screenForEach()

/** ₹22,000 for the house, ready to be saved. */
const rent = async (mode?: EntryKind) => {
  await start(mode)
  await type("22000")
  await pick(mode === "in" ? "Salary" : "House")
}

describe("something that repeats", () => {
  it("is saved today, and planned from its next date on", async () => {
    await rent()
    await press("Repeat, payback No")
    await repeats("Monthly")
    await expect.element(button("Repeat, payback Monthly")).toBeVisible()
    await expect
      .element(effect())
      .toHaveTextContent("Safe to spend: ₹0. Repeats every month, next on Mon, 25 Jan.")
    await press("Save ₹22,000")
    await expect.poll(message).toBe("₹22,000 saved to House. Repeats every month")
    await gone()

    expect(await balance("Everyday card")).toBe(-(1_801_00 + 22_000_00))
    expect(await stored()).toMatchObject([
      { name: "House", label: "bill", startsOn: "2027-01-25", amount: 22_000_00 },
    ])
    expect(saved()).toEqual([])
  })

  it("can take longer from one time to the next", async () => {
    await rent()
    await press("Repeat, payback No")
    await repeats("Monthly")
    await press("More")
    await press("More")
    await expect.element(button("Repeat, payback Every 3 months")).toBeVisible()
    await repeats("Weekly")
    await expect.element(button("Repeat, payback Weekly")).toBeVisible()
    await press("More")
    await press("Save ₹22,000")
    await expect.poll(message).toBe("₹22,000 saved to House. Repeats every 2 weeks")
    expect(await stored()).toMatchObject([
      { rule: { repeats: "week", every: 2 }, startsOn: "2027-01-08" },
    ])
  })

  it("can be income, or paid back by somebody", async () => {
    await rent("in")
    await press("Repeat No")
    await repeats("Monthly")
    await press("Save ₹22,000")
    await expect.poll(message).toBe("₹22,000 added to Main bank. Repeats every month")

    openEntry()
    await type("300")
    await pick("House")
    await press("Repeat, payback No")
    await repeats("Yearly")
    await userEvent.click(page.getByRole("switch", { name: "Someone will pay me back" }))
    await press("Ravi")
    await expect.element(button("Repeat, payback Yearly, Ravi pays back")).toBeVisible()
    await press("Save ₹300")
    await expect.poll(message).toBe("₹300 to get back from Ravi. Repeats every year")
    expect((await stored()).map(({ label }) => label).sort()).toEqual(["income", "move"])
  })

  it("is followed by one that does not", async () => {
    await rent()
    await press("Repeat, payback No")
    await repeats("Monthly")
    await press("Save and next")
    await amountIs("₹0")
    await expect.element(button("Repeat, payback No")).toBeVisible()
    expect(planned()).toHaveLength(1)
  })

  it("is not offered for a refund, or for an entry that is there already", async () => {
    await rent("in")
    await pick("Refund")
    await expect.element(button(/^Repeat/)).not.toBeInTheDocument()
    await press("When Today")
    await expect.element(anotherDay).toHaveAttribute("max", "2026-12-25")
  })
})

describe("a transfer", () => {
  it("can repeat", async () => {
    await start("move")
    await press("Save")
    await type("5000")
    await press("Repeat No")
    await repeats("Monthly")
    await press("Save ₹5,000")
    await expect.poll(message).toBe("₹5,000 moved. To Savings. Repeats every month")
    expect(await balance("Savings")).toBe(5_000_00)
    expect(await stored()).toMatchObject([{ entryKind: "move", name: "To Savings" }])
  })
})

describe("a day to come", () => {
  it("plans it, and changes no balance", async () => {
    await rent()
    await press("When Today")
    await expect.element(page.getByText("A day ahead goes on your horizon instead.")).toBeVisible()
    await userEvent.fill(anotherDay, "2027-01-03")
    await expect
      .element(effect())
      .toHaveTextContent("On your horizon for Sun, 3 Jan. Safe to spend: ₹0.")
    await press("Save ₹22,000")
    await expect.poll(message).toBe("House added for Sun, 3 Jan")

    expect(await balance("Everyday card")).toBe(-1_801_00)
    expect(saved()).toEqual([])
    expect(await stored()).toMatchObject([{ rule: { repeats: "once" }, startsOn: "2027-01-03" }])
  })

  it("is one within ten years", async () => {
    await rent()
    await press("When Today")
    await userEvent.fill(anotherDay, "2037-01-03")
    await expect.element(page.getByText("Choose a day within the next ten years.")).toBeVisible()
    await expect.element(button("Choose a day")).toBeDisabled()
  })
})

describe("a subscription", () => {
  const subscription = async () => {
    await start()
    await type("499")
    await pick("Subscriptions")
    await press("Repeat, payback No")
    await repeats("Monthly")
  }

  it("can be free until a trial ends", async () => {
    await subscription()
    await userEvent.click(page.getByRole("switch", { name: "Free trial" }))
    await expect.element(button("When 25 Jan")).toBeVisible()
    await expect
      .element(effect())
      .toHaveTextContent("Free until Mon, 25 Jan, then every month. Safe to spend stays the same.")
    await press("Save ₹499")
    await expect.poll(message).toBe("Subscriptions added for Mon, 25 Jan, then every month")
    expect(await balance("Everyday card")).toBe(-1_801_00)
    expect(await stored()).toMatchObject([{ label: "subscription", trialEnds: "2027-01-25" }])
  })

  it("has a link to cancel it, which has to be https", async () => {
    await subscription()
    await userEvent.fill(field("Where to cancel it"), "http://example.com")
    await expect.element(page.getByText("Use a link with https.")).toBeVisible()
    await expect.element(button("Check the link")).toBeDisabled()
    await userEvent.fill(field("Where to cancel it"), "https://example.com/account")
    await press("Save ₹499")
    await expect.poll(planned).toMatchObject([{ cancelUrl: "https://example.com/account" }])
  })
})

describe("when the answer to something planned is lost", () => {
  const loseTheAnswer = async () => {
    const { server, app } = behind
    server.on(timelineContracts.saveItem, async (input) => {
      await app.saveItem(input)
      throw new TypeError("no network")
    })
    await press("Save ₹22,000")
    await expect.element(page.getByRole("alert").first()).toBeVisible()
    server.on(timelineContracts.saveItem, app.saveItem)
  }
  const monthly = async () => {
    await rent()
    await press("Repeat, payback No")
    await repeats("Monthly")
    await loseTheAnswer()
  }

  it("is there once after the next try", async () => {
    await monthly()
    await press("Save ₹22,000")
    await gone()
    expect(await stored()).toHaveLength(1)
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 22_000_00))
  })

  it("is not stored a second time as something else", async () => {
    await monthly()
    await repeats("No")
    await press("Save ₹22,000")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The last try was saved. Change it under Bills and subscriptions.")
    await press("Save ₹22,000")
    await expect.poll(() => saved().length).toBe(0)
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 22_000_00))
  })

  describe("and only the entry was sent", () => {
    const loseTheEntry = async () => {
      await rent()
      const { server, app } = behind
      server.on(moneyContracts.saveEntry, async (input) => {
        await app.saveEntry(input)
        throw new TypeError("no network")
      })
      await press("Save ₹22,000")
      await expect.element(page.getByRole("alert").first()).toBeVisible()
      await press("Repeat, payback No")
      await repeats("Monthly")
    }

    it("it repeats from then on, and counts once", async () => {
      await loseTheEntry()
      await press("Save ₹22,000")
      await gone()
      expect(await stored()).toHaveLength(1)
      expect(await balance("Everyday card")).toBe(-(1_801_00 + 22_000_00))
    })

    it("it does not repeat with another amount", async () => {
      await loseTheEntry()
      // The keypad comes back once the panel is closed.
      await press("Repeat, payback Monthly")
      await type("0")
      await press("Save ₹2,20,000")
      await expect
        .element(page.getByRole("alert").first())
        .toHaveTextContent("The last try was saved. You will find it under All entries.")
      expect(planned()).toEqual([])
    })
  })

  it("is stored as it is now when the last try did not get there", async () => {
    await rent()
    await press("Repeat, payback No")
    await repeats("Monthly")
    behind.server.on(timelineContracts.saveItem, () => {
      throw new TypeError("no network")
    })
    await press("Save ₹22,000")
    await expect.element(page.getByRole("alert").first()).toBeVisible()
    await repeats("No")
    await press("Save ₹22,000")
    await expect.poll(message).toBe("₹22,000 saved to House")
    expect(await stored()).toEqual([])
  })
})
