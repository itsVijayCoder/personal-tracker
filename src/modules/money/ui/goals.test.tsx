import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { openEntry } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import {
  accountRow,
  categoryOf,
  checkRow,
  entryRow,
  goalRow,
  idOf,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  amountIs,
  balance,
  behind,
  button,
  field,
  gone,
  message,
  open,
  pick,
  press,
  putBehind,
  saved,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { timelineContracts } from "@/modules/timeline/domain"
import { newId } from "@/shared/id"
import { moneyContracts } from "../domain"
import { AccountList, AccountScreen, AskingGoals, Goals } from "."
// Fetched before the first test, so that no test waits for them to be built.
import "./one-account"
import "./account-list"
import "./account-sheet"
import "./check-sheet"
import "./goal-sheet"
import "./goal-forms"
import "./from-goals"

/*
 * Christmas Day 2026. ₹31,221 in the bank and ₹10,000 in the savings, of which the bike has ₹4,000
 * of ₹50,000 and the trip all of its ₹3,000. ₹3,000 is in no goal.
 */
const bike = goalRow("Bike", { opening: 4_000_00, monthly: 5_000_00 })
const bikeInput = { id: bike.id, version: 1, name: "Bike", target: 50_000_00, monthly: 5_000_00 }
const trip = goalRow("Trip", { opening: 3_000_00, target: 3_000_00 })
const saving = (savings: number) => ({
  accounts: [
    accountRow("Main bank", { colour: "blue" }),
    accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
  ],
  balanceChecks: [checkRow("Main bank", 31_221_00), checkRow("Savings", savings)],
  settings: [settingsRow({ payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") })],
})
const behindIt = { ...saving(10_000_00), goals: [bike, trip] }
screenForEach(behindIt)

const part = page.getByRole("region", { name: "Saving for", exact: true })
const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) => expect.poll(() => words(part)).toMatch(text)
const draw = (content: ReactNode = <Goals />) => {
  open(
    <WithAddress>
      {content}
      <AskingGoals />
    </WithAddress>,
  )
}
const inSheet = (name: string, label: string | RegExp) =>
  sheet(name).getByRole(
    "button",
    typeof label === "string" ? { name: label, exact: true } : { name: label },
  )
const showGoal = async (name: string) => {
  draw()
  await userEvent.click(part.getByRole("button", { name: new RegExp(`^${name}`) }))
  await expect.element(sheet(name)).toBeVisible()
}
const undo = () => {
  const { notice } = useNotice.getState()
  if (notice?.kind === "stored") notice.onUndo?.()
}
/** What the goals hold together with what is in none of them. */
const held = async () => {
  const { goals, setAside } = await behind.app.lists()
  return Object.fromEntries([
    ...goals.map(({ name, holds }) => [name, holds] as const),
    ["free", setAside.free] as const,
  ]) as Record<string, number>
}
const comesOutOf = sheet("Which goal did it come from?")

describe("what is saved for", () => {
  it("says how far each goal is, and what is in none of them", async () => {
    draw()
    await says(/Bike ?8% ?₹5,000 a month gets there in 10 months/)
    await says(/Trip ?100% ?Reached/)
    await says(/In no goal yet ?₹3,000/)
  })

  it("tells somebody without a goal to pick one, and without savings where to begin", async () => {
    await putBehind({
      goals: [],
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 0)],
    })
    draw()
    await says("Pick something to save for.")
    await expect
      .element(part.getByRole("link", { name: "Add a savings account" }))
      .toHaveAttribute("href", "/settings/accounts")
    expect(words(part)).not.toMatch("In no goal yet")
  })

  it("shows no amount and no part of one while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    draw()
    await says(/Bike ?₹•••• a month/)
    expect(words(part)).not.toMatch(/\d/)
    await userEvent.click(part.getByRole("button", { name: /^Bike/ }))
    await expect.element(inSheet("Bike", "Another amount")).toBeVisible()
    expect(words(sheet("Bike"))).not.toMatch(/\d/)
    await userEvent.click(inSheet("Bike", /^Change it/))
    await expect.element(field("How much")).toHaveValue("")
    expect(words(sheet("Change goal"))).not.toMatch(/\d/)
  })

  it("says that they could not be read, not that there are none", async () => {
    behind.server.on(moneyContracts.lists, () => refuse("rule", "No."))
    draw()
    await expect.poll(() => words(part)).toMatch(/Try again/)
    expect(words(part)).not.toMatch("Pick something")
  })
})

describe("the form of a goal", () => {
  it("says when it gets there by what it holds now, also once that was changed elsewhere", async () => {
    draw()
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change it/))
    const words = (months: number) => `₹5,000 a month gets there in ${String(months)} months.`
    await expect.element(field("Each month")).toHaveAccessibleDescription(words(10))
    await behind.app.correctGoals({
      goals: [{ id: newId(), goalId: bike.id, was: 4_000_00, now: 7_000_00 }],
    })
    await behind.client.invalidateQueries()
    await expect.element(field("Each month")).toHaveAccessibleDescription(words(9))
  })
})

describe("a new goal", () => {
  it("takes a year unless told otherwise, and gets what is saved for it already", async () => {
    draw()
    await press("New goal")
    await userEvent.fill(field("Saving for"), "New phone")
    await userEvent.fill(field("How much"), "24000")
    await expect.element(field("Each month")).toHaveValue("2,000")
    await expect
      .poll(() => words(sheet("New goal")))
      .toMatch("₹2,000 a month gets there in a year.")
    await userEvent.fill(field("Saved for it already"), "3001")
    await press("Save goal")
    await expect.element(page.getByText("That is more than is free in your savings.")).toBeVisible()
    await userEvent.fill(field("Saved for it already"), "3000")
    await press("Save goal")
    await gone("New goal")
    await expect.poll(message).toBe("Goal added")
    expect(await held()).toEqual({ Bike: 4_000_00, Trip: 3_000_00, "New phone": 3_000_00, free: 0 })
    await says(/New phone.*12%/)
  })

  it("keeps what is saved for it in sight when all of that went into another", async () => {
    draw()
    await press("New goal")
    await userEvent.fill(field("Saving for"), "New phone")
    await userEvent.fill(field("How much"), "24000")
    await userEvent.fill(field("Saved for it already"), "1000")
    await behind.app.correctGoals({
      goals: [{ id: newId(), goalId: bike.id, was: 4_000_00, now: 7_000_00 }],
    })
    await behind.client.invalidateQueries()
    await press("Save goal")
    await expect.element(page.getByText("That is more than is free in your savings.")).toBeVisible()
    await expect
      .poll(() => words(sheet("New goal")))
      .toMatch("Nothing is free in your savings now.")
    await userEvent.fill(field("Saved for it already"), "")
    await press("Save goal")
    await gone("New goal")
    expect(await held()).toMatchObject({ Bike: 7_000_00, "New phone": 0 })
  })

  it("says why there is no form while the lists cannot be read", async () => {
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    draw()
    await press("New goal")
    await expect.poll(() => words(sheet("New goal"))).toMatch(/Try later\. ?Try again/)
    behind.server.on(moneyContracts.lists, behind.app.lists)
    await userEvent.click(inSheet("New goal", "Try again"))
    await expect.element(field("Saving for")).toBeVisible()
  })

  it("says no old amount as free when the lists could not be read again", async () => {
    draw()
    await says("In no goal yet")
    await behind.app.saveEntry({
      ...{ id: idOf("Sofa"), version: 0, kind: "out", date: "2026-12-25", note: "" },
      ...{ accountId: idOf("Savings"), toAccountId: null, amount: 3_000_00, goalId: null },
      ...{ categoryId: categoryOf("House").id, beforeCheck: false, toBeforeCheck: false },
    })
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    await behind.client.invalidateQueries()
    await press("New goal")
    await expect.poll(() => words(sheet("New goal"))).toMatch(/Try later\. ?Try again/)
    await expect.element(field("Saved for it already")).not.toBeInTheDocument()
    behind.server.on(moneyContracts.lists, behind.app.lists)
    await userEvent.click(inSheet("New goal", "Try again"))
    await expect.element(field("Saving for")).toBeVisible()
    await expect.element(field("Saved for it already")).not.toBeInTheDocument()
  })

  it("keeps what was typed out of sight until the lists are there again", async () => {
    draw()
    await press("New goal")
    await userEvent.fill(field("Saving for"), "New phone")
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    await behind.client.invalidateQueries()
    await expect.poll(() => words(sheet("New goal"))).toMatch(/Try later\. ?Try again/)
    await expect.element(field("Saving for")).not.toBeInTheDocument()
    behind.server.on(moneyContracts.lists, behind.app.lists)
    await userEvent.click(inSheet("New goal", "Try again"))
    await expect.element(field("Saving for")).toHaveValue("New phone")
  })

  it("stays open with what is free by then when that is not enough any more", async () => {
    draw()
    await press("New goal")
    await userEvent.fill(field("Saving for"), "New phone")
    await userEvent.fill(field("How much"), "24000")
    await userEvent.fill(field("Saved for it already"), "3000")
    await behind.app.correctGoals({
      goals: [{ id: newId(), goalId: bike.id, was: 4_000_00, now: 6_000_00 }],
    })
    await press("Save goal")
    await expect
      .poll(() => words(sheet("New goal")))
      .toMatch(/₹1,000 of your savings is in no goal.*That is more than is free in your savings/)
    await expect.element(page.getByText("That is more than is free in your savings.")).toBeVisible()
    await userEvent.fill(field("Saved for it already"), "1000")
    await press("Save goal")
    await gone("New goal")
    await expect.poll(message).toBe("Goal added")
    expect(await held()).toMatchObject({ Bike: 6_000_00, "New phone": 1_000_00, free: 0 })
  })

  it("needs a name of its own and an amount", async () => {
    draw()
    await press("New goal")
    await press("Save goal")
    await expect.element(page.getByText("Give it a name.")).toBeVisible()
    await userEvent.fill(field("Saving for"), "bike")
    await userEvent.fill(field("How much"), "0")
    await expect.element(field("How much")).toHaveAccessibleDescription("Use ₹1 or more.")
    await expect.element(field("Saving for")).toHaveAccessibleDescription(/already/)
    expect(behind.server.asked(moneyContracts.saveGoal)).toEqual([])
  })
})

describe("a goal", () => {
  it("is saved for in one tap, out of the usual account", async () => {
    await showGoal("Bike")
    await expect.element(sheet("Bike")).toHaveAccessibleDescription("₹4,000 of ₹50,000")
    await expect.poll(() => words(sheet("Bike"))).toMatch("Add from Main bank to Savings")
    expect(words(sheet("Bike"))).toMatch("leaves safe to spend straight away")
    await userEvent.click(inSheet("Bike", "₹1,000"))
    await gone("Bike")
    await expect.poll(message).toBe("₹1,000 saved towards Bike")
    expect(await held()).toEqual({ Bike: 5_000_00, Trip: 3_000_00, free: 3_000_00 })
    expect(await balance("Main bank")).toBe(30_221_00)
    await says(/Bike.*10%/)
  })

  it("is saved for by another amount on the Add screen, which knows the goal", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", "Another amount"))
    await expect.element(sheet("Add")).toBeVisible()
    await amountIs("₹0")
    for (const key of ["7", "5", "0"]) await press(key)
    await press("Save ₹750")
    await gone()
    expect(saved()).toMatchObject([{ kind: "move", amount: 750_00, goalId: bike.id }])
    expect((await held()).Bike).toBe(4_750_00)
  })

  it("changes, and holds what it held", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change it/))
    await expect.element(field("Saving for")).toHaveValue("Bike")
    await expect.element(field("Saved for it already")).not.toBeInTheDocument()
    await userEvent.fill(field("Each month"), "")
    await userEvent.fill(field("How much"), "8000")
    await press("Save goal")
    await expect.poll(message).toBe("Goal saved")
    // The goal is still open behind the form.
    await expect.element(sheet("Bike")).toHaveAccessibleDescription("₹4,000 of ₹8,000")
    await expect.poll(() => words(sheet("Bike"))).toMatch("₹4,000 left to save")
  })

  it("closes when it was changed elsewhere, as it would only show what is old", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change it/))
    await userEvent.fill(field("How much"), "8000")
    await behind.app.saveGoal({ ...bikeInput, name: "Red bike" })
    await press("Save goal")
    await gone("Change goal")
    await expect.poll(() => useNotice.getState().notice?.kind).toBe("refused")
    await expect.element(sheet("Red bike")).toBeVisible()
    expect((await behind.app.lists()).goals[0]).toMatchObject({
      ...{ name: "Red bike", target: 50_000_00 },
    })
  })

  it("takes savings that are in no goal, and no more than there are", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "7001")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.element(page.getByText("That is more than is free in your savings.")).toBeVisible()
    await userEvent.fill(field("It holds"), "6500")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds ₹6,500 now")
    expect(await held()).toEqual({ Bike: 6_500_00, Trip: 3_000_00, free: 500_00 })
    expect(await balance("Savings")).toBe(10_000_00)
  })

  it("says no old amount as held when the lists could not be read again", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "6500")
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    await behind.client.invalidateQueries()
    await expect.poll(() => words(sheet("What Bike holds"))).toMatch(/Try later\. ?Try again/)
    await expect.element(field("It holds")).not.toBeInTheDocument()
    behind.server.on(moneyContracts.lists, behind.app.lists)
    await userEvent.click(inSheet("What Bike holds", "Try again"))
    await expect.element(field("It holds")).toHaveValue("6500")
  })

  it("says what it can hold by then when that is less than was seen", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "7000")
    await behind.app.correctGoals({
      goals: [{ id: newId(), goalId: trip.id, was: 3_000_00, now: 5_000_00 }],
    })
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect
      .poll(() => words(sheet("What Bike holds")))
      .toMatch(/so it can hold up to ₹5,000.*That is more than is free in your savings/)
    await userEvent.fill(field("It holds"), "5000")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await gone("What Bike holds")
    await expect.poll(message).toBe("Bike holds ₹5,000 now")
    expect(await held()).toEqual({ Bike: 5_000_00, Trip: 5_000_00, free: 0 })
  })

  it("can say it again when the goal itself holds something else by then", async () => {
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "6000")
    await behind.app.correctGoals({
      goals: [{ id: newId(), goalId: bike.id, was: 4_000_00, now: 5_000_00 }],
    })
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect
      .poll(() => words(sheet("What Bike holds")))
      .toMatch("What this goal holds has changed. Look at it again.")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds ₹6,000 now")
  })

  it("says that safe to spend stays when the usual account is not part of it", async () => {
    await putBehind({
      ...behindIt,
      accounts: [
        accountRow("Main bank", { counts: false }),
        accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      ],
    })
    await showGoal("Bike")
    await expect.poll(() => words(sheet("Bike"))).toMatch("Safe to spend stays the same")
    expect(words(sheet("Bike"))).not.toMatch("straight away")
  })

  it("says so when what was saved is not for it, as the savings are none any more", async () => {
    await showGoal("Bike")
    await expect.element(inSheet("Bike", "₹500")).toBeVisible()
    const { app } = behind
    await app.saveAccount({
      ...{ id: idOf("Savings"), version: 1, name: "Savings", typeId: typeOf("Wallet").id },
      ...{ behaviour: "spend", colour: "teal", opening: null, details: { counts: true } },
      fromGoals: [
        { goalId: bike.id, amount: 4_000_00 },
        { goalId: trip.id, amount: 3_000_00 },
      ],
    })
    await userEvent.click(inSheet("Bike", "₹500"))
    await expect.poll(message).toBe("₹500 moved, but nothing was saved for Bike")
    expect(await balance("Savings")).toBe(10_500_00)
    expect((await held()).Bike).toBe(0)
  })

  it("says so when it came out of savings as well, which puts nothing by", async () => {
    await putBehind({
      ...behindIt,
      accounts: [...behindIt.accounts, accountRow("Cash", { position: 2 })],
      balanceChecks: [...behindIt.balanceChecks, checkRow("Cash", 300_00)],
    })
    await showGoal("Bike")
    await expect.element(inSheet("Bike", "₹500")).toBeVisible()
    await behind.app.saveAccount({
      ...{ id: idOf("Main bank"), version: 1, name: "Main bank", typeId: typeOf("Savings").id },
      ...{ behaviour: "aside", colour: "blue", opening: null, details: {} },
    })
    await userEvent.click(inSheet("Bike", "₹500"))
    await expect.poll(message).toBe("₹500 moved, but nothing was saved for Bike")
    expect((await held()).Bike).toBe(4_000_00)
  })

  it("says why nothing can be put by while the figures cannot be read", async () => {
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Try later."))
    await showGoal("Bike")
    await expect.poll(() => words(sheet("Bike"))).toMatch(/Try later\. ?Try again/)
    behind.server.on(timelineContracts.moneySnapshot, behind.app.snapshot)
    await userEvent.click(inSheet("Bike", "Try again"))
    await expect.poll(() => words(sheet("Bike"))).toMatch("Add from Main bank to Savings")
  })

  it("ends, frees what it held, and opens again with all of it", async () => {
    await putBehind({
      ...behindIt,
      balanceChecks: [checkRow("Main bank", 31_221_00), checkRow("Savings", 9_000_00)],
      transactions: [
        entryRow("Put by", {
          ...{ kind: "move", toAccountId: idOf("Savings"), amount: 1_000_00, goalId: bike.id },
          date: "2026-12-22",
        }),
      ],
    })
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", "End it"))
    await gone("Bike")
    await expect.poll(message).toBe("Bike ended. ₹5,000 is free again")
    await says(/Trip.*Bike ?Ended/)
    await says(/In no goal yet ?₹7,000/)
    await userEvent.click(part.getByRole("button", { name: /^Bike/ }))
    await userEvent.click(inSheet("Bike", "Open it again"))
    await expect.poll(message).toBe("Bike is open again")
    expect((await held()).Bike).toBe(5_000_00)
  })

  it("says what is free by then, not what it held when it was opened", async () => {
    await showGoal("Bike")
    await behind.app.saveEntry({
      ...{ id: idOf("Tyres"), version: 0, kind: "out", date: "2026-12-25", note: "" },
      ...{ accountId: idOf("Savings"), toAccountId: null, amount: 1_000_00, goalId: bike.id },
      ...{ categoryId: categoryOf("House").id, beforeCheck: false, toBeforeCheck: false },
    })
    await userEvent.click(inSheet("Bike", "Delete it"))
    await expect.poll(message).toBe("Bike ended. ₹3,000 is free again")
  })

  it("is deleted when nothing was ever for it, and is there again after Undo", async () => {
    await showGoal("Trip")
    await userEvent.click(inSheet("Trip", "Delete it"))
    await expect.poll(message).toBe("Trip deleted. ₹3,000 is free again")
    await expect.poll(() => words(part)).not.toMatch("Trip")
    undo()
    await says(/Trip ?100% ?Reached/)
  })
})

describe("a goal that more was taken out of than was put by", () => {
  /** ₹1,000 more than the ₹4,000 of the bike was paid for it, and ₹2,000 is in no goal. */
  const short = {
    ...behindIt,
    transactions: [
      entryRow("Frame", {
        ...{ kind: "out", accountId: idOf("Savings"), amount: 5_000_00, goalId: bike.id },
        ...{ categoryId: categoryOf("House").id, date: "2026-12-22" },
      }),
    ],
  }
  const why = "₹1,000 more was spent on this than you had put by."

  it("says so, and counts it among what is left to save", async () => {
    await putBehind({ ...short, goals: [{ ...bike, target: 9_000_00 }, trip] })
    draw()
    await says(/Bike ?0% ?₹5,000 a month gets there in 2 months/)
    await userEvent.click(part.getByRole("button", { name: /^Bike/ }))
    await expect.element(sheet("Bike")).toHaveAccessibleDescription("₹0 of ₹9,000")
    await expect
      .poll(() => words(sheet("Bike")))
      .toMatch(`${why} What you put by next covers that first.`)
    await userEvent.click(inSheet("Bike", /^Change it/))
    await expect
      .element(field("Each month"))
      .toHaveAccessibleDescription("₹5,000 a month gets there in 2 months.")
    await userEvent.fill(field("Each month"), "")
    await press("Save goal")
    await expect.poll(() => words(sheet("Bike"))).toMatch("₹10,000 left to save")
  })

  it("says it no more once that is covered", async () => {
    await putBehind(short)
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", "₹2,000"))
    await expect.poll(message).toBe("₹2,000 saved towards Bike")
    await userEvent.click(part.getByRole("button", { name: /^Bike/ }))
    await expect.element(sheet("Bike")).toHaveAccessibleDescription("₹1,000 of ₹50,000")
    expect(words(sheet("Bike"))).not.toMatch("more was spent")
  })

  it("starts again from nothing when somebody saves that it holds nothing", async () => {
    await putBehind(short)
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await expect
      .element(field("It holds"))
      .toHaveAccessibleDescription(
        `${why} Save ₹0 to start again from nothing, or up to ₹2,000 from what is in no goal.`,
      )
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds ₹0 now")
    await expect.poll(() => words(sheet("Bike"))).not.toMatch("more was spent")
    expect(await held()).toEqual({ Bike: 0, Trip: 3_000_00, free: 2_000_00 })
    undo()
    await expect.poll(() => words(sheet("Bike"))).toMatch(why)
  })

  it("holds what somebody says", async () => {
    await putBehind(short)
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "300")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds ₹300 now")
    expect(await held()).toEqual({ Bike: 300_00, Trip: 3_000_00, free: 1_700_00 })
  })

  it("says nothing of it while amounts are hidden, and forgets it only when told to", async () => {
    await putBehind(short)
    setPreferences({ hidden: true })
    await showGoal("Bike")
    await expect.element(inSheet("Bike", "Another amount")).toBeVisible()
    expect(words(sheet("Bike"))).not.toMatch(/\d|more was spent/)
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await expect.element(field("It holds")).toHaveValue("")
    expect(words(sheet("What Bike holds"))).not.toMatch(/\d|more was spent/)
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await gone("What Bike holds")
    expect(behind.server.asked(moneyContracts.correctGoals)).toEqual([])
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "0")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await gone("What Bike holds")
    expect((await behind.app.lists()).goals[0]).toMatchObject({ holds: 0, short: 0 })
  })
})

describe("goals that hold more than there is", () => {
  // ₹1,000 less than the goals have, as after the job stored a payment.
  const less = { ...behindIt, ...saving(6_000_00) }

  it("say so, promise nothing, and ask which one it came from until somebody says", async () => {
    await putBehind(less)
    draw()
    await says("Your goals hold ₹1,000 more than you have set aside.")
    await says(/Bike ?At most ₹4,000 of ₹50,000 ?Trip ?At most ₹3,000 of ₹3,000/)
    expect(words(part)).not.toMatch(/%|Reached|left to save|gets there|In no goal/)
    await press("Say where it came from")
    await expect
      .element(comesOutOf)
      .toHaveAccessibleDescription("Your goals hold ₹1,000 more than you have set aside.")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.poll(() => words(comesOutOf)).toMatch("₹1,000 still to take out")
    await userEvent.fill(field("From Bike"), "400")
    await expect.poll(() => words(comesOutOf)).toMatch("₹600 still to take out")
    await userEvent.fill(field("From Trip"), "700")
    await expect.poll(() => words(comesOutOf)).toMatch("₹100 too much")
    await userEvent.fill(field("From Trip"), "600")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.poll(message).toBe("Goals saved")
    expect(await held()).toEqual({ Bike: 3_600_00, Trip: 2_400_00, free: 0 })
    await says(/Trip ?80% ?₹600 left to save/)
    expect(words(part)).not.toMatch("more than you have")
  })

  it("take nothing when that was said on another device meanwhile", async () => {
    await putBehind(less)
    draw()
    await press("Say where it came from")
    await userEvent.fill(field("From Trip"), "1000")
    const goals = [{ id: newId(), goalId: bike.id, was: 4_000_00, now: 3_000_00 }]
    await behind.app.correctGoals({ over: 1_000_00, goals })
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.poll(message).toBe("What your goals hold has changed. Look at it again.")
    expect(await held()).toEqual({ Bike: 3_000_00, Trip: 3_000_00, free: 0 })
    await says(/Trip ?100% ?Reached/)
  })

  it("claim no more where one of them is lowered by only a part of what is missing", async () => {
    await putBehind(less)
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await expect
      .element(field("It holds"))
      .toHaveAccessibleDescription("Your goals hold ₹1,000 more than you have set aside.")
    await userEvent.fill(field("It holds"), "3600")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds at most ₹3,600 now")
    await userEvent.click(inSheet("Bike", /^Change what it holds/))
    await userEvent.fill(field("It holds"), "3000")
    await userEvent.click(inSheet("What Bike holds", "Save"))
    await expect.poll(message).toBe("Bike holds ₹3,000 now")
  })

  it("promise no month either where one of them is changed", async () => {
    await putBehind(less)
    await showGoal("Bike")
    await userEvent.click(inSheet("Bike", /^Change it/))
    await expect.element(field("Each month")).toHaveValue("5,000")
    expect(words(sheet("Change goal"))).not.toMatch("gets there")
    await expect
      .element(field("Each month"))
      .toHaveAccessibleDescription("A plan for yourself. It moves no money.")
  })

  it("name the only one that holds something, still to be confirmed", async () => {
    await putBehind({ ...less, goals: [goalRow("Bike", { opening: 7_000_00 }), goalRow("Trip")] })
    draw()
    await press("Say where it came from")
    const only = sheet("This comes out of Bike")
    await expect.element(only.getByRole("textbox", { name: "From Bike" })).toHaveValue("1,000")
    expect(await held()).toMatchObject({ Bike: 7_000_00 })
    await userEvent.click(only.getByRole("button", { name: "Save", exact: true }))
    await expect.poll(message).toBe("Goals saved")
    expect(await held()).toEqual({ Bike: 6_000_00, Trip: 0, free: 0 })
  })

  it("take no more from one than it holds", async () => {
    await putBehind({ ...less, ...saving(2_000_00) })
    draw()
    await press("Say where it came from")
    await userEvent.fill(field("From Bike"), "4500")
    await userEvent.fill(field("From Trip"), "500")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.element(field("From Bike")).toHaveAccessibleDescription(/more than it holds/)
    expect(await held()).toMatchObject({ Bike: 4_000_00 })
  })

  it("free nothing that is not there when one ends", async () => {
    await putBehind(less)
    await showGoal("Trip")
    await userEvent.click(inSheet("Trip", "Delete it"))
    await expect.poll(message).toBe("Trip deleted. ₹2,000 is free again")
    await says(/In no goal yet ?₹2,000/)
  })
})

describe("a change that takes what goals hold", () => {
  /** Spends ₹5,000 of the savings, though only ₹3,000 is in no goal. */
  const spend = async () => {
    draw()
    openEntry("out")
    for (const key of ["5", "0", "0", "0"]) await press(key)
    await press(/^Paid with/)
    await userEvent.click(
      page.getByRole("group", { name: "Paid with" }).getByRole("button", { name: /^Savings/ }),
    )
    await pick("House")
    await press("Save ₹5,000")
    await expect.element(comesOutOf).toBeVisible()
  }
  const all = { show: "all", search: "", amounts: "shown" } as const
  const entries = async () => (await behind.app.entries(all)).entries

  it("asks on top of the Add screen, and stores both in one, for one Undo", async () => {
    await spend()
    await expect
      .element(comesOutOf)
      .toHaveAccessibleDescription("Your goals would hold ₹2,000 more than you have set aside.")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Trip", exact: true }))
    await expect.element(field("From Trip")).toHaveValue("2,000")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await gone()
    expect(await held()).toEqual({ Bike: 4_000_00, Trip: 1_000_00, free: 0 })
    undo()
    await expect.poll(held).toEqual({ Bike: 4_000_00, Trip: 3_000_00, free: 3_000_00 })
    expect(await entries()).toEqual([])
  })

  it("keeps what was typed when nobody wants to say, and stores nothing", async () => {
    await spend()
    await userEvent.keyboard("{Escape}")
    await expect.element(comesOutOf).not.toBeInTheDocument()
    await expect.element(sheet("Add")).toBeVisible()
    await amountIs("₹5,000")
    await expect.element(button("Save ₹5,000")).toBeEnabled()
    expect(await entries()).toEqual([])
    expect(await held()).toEqual({ Bike: 4_000_00, Trip: 3_000_00, free: 3_000_00 })
    await press("Save ₹5,000")
    await expect.element(comesOutOf).toBeVisible()
  })

  it("asks when savings become money to spend, on top of the form with all that is typed", async () => {
    draw(<AccountList />)
    await press(/^Savings/)
    const form = sheet("Edit account")
    await userEvent.fill(field("Name"), "Everyday money")
    await userEvent.click(form.getByRole("radio", { name: "Wallet" }))
    await press("Save changes")
    await expect.element(comesOutOf).toBeVisible()
    await userEvent.keyboard("{Escape}")
    await expect.element(comesOutOf).not.toBeInTheDocument()
    await expect.element(form).toBeVisible()
    await expect.poll(() => words(form)).toMatch("Not saved. Say which goal it came from")
    await expect.element(field("Name")).toHaveValue("Everyday money")
    expect(await balance("Savings")).toBe(10_000_00)

    await press("Save changes")
    await userEvent.fill(comesOutOf.getByRole("textbox", { name: "From Bike" }), "4000")
    await userEvent.fill(comesOutOf.getByRole("textbox", { name: "From Trip" }), "3000")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.element(form).not.toBeInTheDocument()
    await expect.poll(message).toBe("Account saved")
    expect(await held()).toEqual({ Bike: 0, Trip: 0, free: 0 })
  })

  it("asks when the savings are found to be less, on top of that sheet", async () => {
    window.history.replaceState(null, "", `${window.location.pathname}?id=${idOf("Savings")}`)
    draw(<AccountScreen />)
    await press("Adjust")
    const check = sheet("What does Savings show?")
    await userEvent.fill(field("Amount"), "6500")
    await press("Save amount")
    await expect.element(comesOutOf).toBeVisible()
    await userEvent.keyboard("{Escape}")
    await expect.element(comesOutOf).not.toBeInTheDocument()
    await expect.element(check).toBeVisible()
    await expect.element(field("Amount")).toHaveValue("6500")
    expect(await balance("Savings")).toBe(10_000_00)
    await press("Save amount")
    await userEvent.click(comesOutOf.getByRole("button", { name: "Bike", exact: true }))
    await userEvent.click(comesOutOf.getByRole("button", { name: "Save", exact: true }))
    await expect.element(check).not.toBeInTheDocument()
    expect(await held()).toEqual({ Bike: 3_500_00, Trip: 3_000_00, free: 0 })
    window.history.replaceState(null, "", window.location.pathname)
  })
})
