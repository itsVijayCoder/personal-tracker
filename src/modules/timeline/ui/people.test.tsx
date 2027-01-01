import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts } from "@/modules/money/domain"
import {
  accountRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
} from "../../../../tests/fixtures/lists"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  amountIs,
  balance,
  behind,
  button,
  effect,
  field,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { timelineContracts } from "../domain"
import { PersonScreen, PlanScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./even-sheet"
import "./one-person"
import "./plan-lists"

/* Christmas Day 2026. Ravi owes ₹1,370, and ₹500 is to be paid back to Meena. */
const ravi = idOf("Ravi")
const paysBack = itemRow("Ravi pays back", {
  ...({
    entryKind: "move",
    label: "move",
    accountId: ravi,
    toAccountId: idOf("Main bank"),
  } as const),
  ...{ amount: 1_000_00, rule: { repeats: "once" }, startsOn: "2027-01-05", since: 1 },
})
const between = (forRavi: number, items: (typeof paysBack)[] = []) => ({
  accounts: [accountRow("Main bank"), personRow("Ravi"), personRow("Meena")],
  balanceChecks: [
    checkRow("Main bank", 30_000_00),
    checkRow("Ravi", forRavi),
    checkRow("Meena", -500_00),
  ],
  items,
})

screenForEach(between(1_370_00))
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (where: { query: () => Element | null }, text: string | RegExp) =>
  expect.poll(() => words(where)).toMatch(text)
const part = (name: string) => page.getByRole("region", { name, exact: true })
const partSays = (name: string, text: string | RegExp) => says(part(name), text)
const pageSays = (text: string | RegExp) => says({ query: () => document.body }, text)
const showPlan = () => {
  open(
    <WithAddress>
      <PlanScreen />
    </WithAddress>,
  )
}
const showPerson = (id = ravi) => {
  window.history.replaceState(null, "", `${pathname}?id=${id}`)
  open(
    <WithAddress>
      <PersonScreen />
    </WithAddress>,
  )
}
const even = sheet("Call it even")

describe("lent and borrowed on Plan", () => {
  it("has everybody with whom something is open, and leads to them", async () => {
    await putBehind(between(1_370_00, [paysBack]))
    showPlan()
    await partSays("Lent and borrowed", /Ravi Owes you, due 5 Jan\s*\+₹1,370/)
    await partSays("Lent and borrowed", /Meena You owe them\s*−₹500/)
    await expect
      .element(page.getByRole("link", { name: /^Ravi/ }))
      .toHaveAttribute("href", `/money/person?id=${ravi}`)
  })

  it("says when a day was missed", async () => {
    await putBehind(between(1_370_00, [{ ...paysBack, startsOn: "2026-12-20" }]))
    showPlan()
    await partSays("Lent and borrowed", /Owes you, was due 20 Dec/)
  })

  it("says that nobody owes anybody", async () => {
    await putBehind({
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 1_00)],
    })
    showPlan()
    await partSays("Lent and borrowed", "Nobody owes anybody.")
    await press("Add what you lend or borrow")
    await expect.element(button("To Choose")).toBeVisible()
  })

  it("does not say which way it goes while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    await putBehind(between(1_370_00, [paysBack]))
    showPlan()
    await partSays("Lent and borrowed", /Ravi Due 5 Jan/)
    expect(words(part("Lent and borrowed"))).not.toMatch(/\bowe|[+−]|370/i)
  })
})

describe("the day on which lent money comes back", () => {
  it("goes on the horizon in one go with what was lent, and one Undo takes back both", async () => {
    await putBehind(between(0))
    await start("move")
    await type("800")
    await press(/^To /)
    await press(/^Ravi/)
    await press("Paid back No")
    await userEvent.fill(page.getByLabelText("Ravi pays back on"), "2027-01-05")
    await expect.element(button("Paid back 5 Jan")).toBeVisible()
    await says(effect(), /Ravi pays back on Tue, 5 Jan\./)
    await press("Save ₹800")
    await gone()
    expect(message()).toBe("₹800 moved. Lent to Ravi. Ravi pays back on Tue, 5 Jan")
    expect(await balance("Ravi")).toBe(800_00)
    expect(await behind.app.rows("items")).toMatchObject([
      { accountId: ravi, toAccountId: idOf("Main bank"), startsOn: "2027-01-05" },
    ])
    const { notice } = useNotice.getState()
    if (notice?.kind === "stored") notice.onUndo?.()
    await expect.poll(() => balance("Ravi")).toBe(0)
    expect(await behind.app.rows("items")).toEqual([])
  })

  it("cannot be one that is over", async () => {
    await putBehind(between(0))
    await start("move")
    await type("800")
    await press(/^To /)
    await press(/^Ravi/)
    await press("Paid back No")
    await userEvent.fill(page.getByLabelText("Ravi pays back on"), "2026-12-20")
    await expect.element(button("Choose a day")).toBeDisabled()
    await pageSays("Choose a day to come, within the next ten years.")
  })
})

describe("the page of a person", () => {
  it("says what is open, and opens it to be paid back", async () => {
    showPerson()
    await pageSays(/₹1,370.*Ravi owes you this\./)
    await press("Paid back")
    await amountIs("₹1,370")
    await says(effect(), /This settles it with Ravi\./)
    await press("Save ₹1,370")
    await gone()
    await pageSays("Nothing is open with Ravi.")
    await expect.element(button("Lend or borrow")).toBeVisible()
  })

  it("turns the figure round when more is paid back", async () => {
    showPerson()
    await press("A part of it")
    await type("2000")
    await says(effect(), /You will owe Ravi ₹630\./)
    await press("Save ₹2,000")
    await gone()
    await pageSays(/₹630.*You owe Ravi this\./)
  })

  it("sets a day for what has none", async () => {
    showPerson()
    await partSays("Planned", "No day to pay it back.")
    await press("Set a day")
    await says(effect(), /On your horizon for Mon, 25 Jan\./)
    await press("Save ₹1,370")
    await gone()
    await partSays("Planned", /25 Jan.*Ravi pays back.*Once.*₹1,370/)
    await expect.element(button("Set a day")).not.toBeInTheDocument()
  })

  it("says so when there is nobody", async () => {
    showPerson(idOf("Somebody"))
    await pageSays("Nobody is here by that name.")
  })

  it("does not say which way it goes while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    showPerson()
    await pageSays("Open with Ravi.")
    expect(words({ query: () => document.body })).not.toMatch(/owes|1,370/)
  })
})

describe("a payment each week that goes to somebody else from now on", () => {
  const each = { ...paysBack, name: "Each week", since: null, accountId: idOf("Main bank") }
  const weekly = { ...each, rule: { repeats: "week", every: 1 } } as const

  it("has its open day with the one who had it, and the next with the other", async () => {
    const was = { toAccountId: ravi, startsOn: "2026-12-22", endsOn: "2026-12-28" } as const
    const is = { id: idOf("Later"), toAccountId: idOf("Meena"), startsOn: "2026-12-29" } as const
    const items = [
      { ...weekly, ...was },
      { ...weekly, ...is },
    ]
    const waits = settlementRow("Ravi pays back", "2026-12-22", { result: "reopened" })
    await putBehind({ ...between(1_370_00, items), settlements: [waits] })
    showPerson()
    await partSays("Planned", /22 Dec\s*Each week/)
    showPerson(idOf("Meena"))
    await partSays("Planned", /29 Dec\s*Each week/)
  })
})

describe("what is planned to pay somebody back", () => {
  const plan = sheet("Ravi pays back")
  const late = { ...paysBack, startsOn: "2026-12-24" as const }
  const openPlan = async () => {
    await press(/Ravi pays back/)
    await expect.element(plan).toBeVisible()
  }
  /** Another device was paid some of it in the meantime. */
  const paidElsewhere = (amount: number) =>
    behind.app.saveEntry({
      ...{ id: idOf("since"), version: 0, kind: "move", accountId: ravi },
      ...{ toAccountId: idOf("Main bank"), amount, date: "2026-12-25", note: "" },
      ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false },
    })

  it("is said before a part is stored, and is on the page after it", async () => {
    await putBehind(between(1_370_00, [paysBack]))
    showPerson()
    await partSays("Planned", /₹1,000/)
    await press("A part of it")
    await type("400")
    await says(effect(), /₹600 stays planned for Tue, 5 Jan\./)
    await press("Save ₹400")
    await gone()
    await partSays("Planned", /5 Jan.*Ravi pays back.*₹600/)
  })

  it("shows the new amount when some was paid elsewhere, and stores that one", async () => {
    showPerson()
    await press("Paid back")
    await amountIs("₹1,370")
    await paidElsewhere(370_00)
    await press("Save ₹1,370")
    await amountIs("₹1,000")
    expect(await balance("Ravi")).toBe(1_000_00)
    await press("Save ₹1,000")
    await gone()
    expect(await balance("Ravi")).toBe(0)
  })

  it("sets no day for what was paid elsewhere in the meantime", async () => {
    showPerson()
    await press("Set a day")
    await amountIs("₹1,370")
    await paidElsewhere(1_370_00)
    await press("Save ₹1,370")
    await pageSays(/Something else is open by now\./)
    expect(await behind.app.rows("items")).toEqual([])
  })

  it("cannot be more than is open, and keeps its amount when only its day changes", async () => {
    await putBehind(between(1_370_00, [paysBack]))
    showPerson()
    await openPlan()
    const typed = plan.getByRole("textbox", { name: "Amount", exact: true })
    await userEvent.fill(typed, "2000")
    await userEvent.click(plan.getByRole("button", { name: "Save changes" }))
    await says(plan, /₹1,370 is open with Ravi\./)
    expect(behind.server.asked(timelineContracts.saveItem)).toEqual([])
    await userEvent.keyboard("{Escape}")
    await gone("Ravi pays back")

    await openPlan()
    await userEvent.fill(plan.getByLabelText("Next on"), "2027-01-20")
    await userEvent.click(plan.getByRole("button", { name: "Save changes" }))
    await gone("Ravi pays back")
    await partSays("Planned", /20 Jan.*Ravi pays back.*₹1,000/)
    expect(behind.server.asked(timelineContracts.saveItem)).toHaveLength(1)
    expect(behind.server.asked(timelineContracts.saveItem)[0]).not.toHaveProperty("amount")
  })

  it("stays open when it is to repeat from a day that is over", async () => {
    await putBehind(between(1_370_00, [late]))
    showPerson()
    await openPlan()
    await userEvent.click(plan.getByText("Weekly", { exact: true }))
    await userEvent.click(plan.getByRole("button", { name: "Save changes" }))
    await says(plan, /This day is over\. Choose today or a day to come\./)
    expect(behind.server.asked(timelineContracts.saveItem)).toEqual([])
    await userEvent.fill(plan.getByLabelText("Next on"), "2026-12-28")
    await userEvent.click(plan.getByRole("button", { name: "Save changes" }))
    await gone("Ravi pays back")
    expect(behind.server.asked(timelineContracts.saveItem)[0]).toMatchObject({ shown: 1_000_00 })
  })

  it("is paid with one tap, as an entry like any other", async () => {
    await putBehind(between(1_370_00, [late]))
    showPerson()
    await openPlan()
    await says(plan, /due yesterday|due Thu, 24 Dec/)
    expect(words(plan)).not.toMatch(/counts as paid/)
    await userEvent.click(plan.getByRole("button", { name: "It is done" }))
    await gone("Ravi pays back")
    expect(message()).toBe("Ravi pays back is done")
    expect(await balance("Ravi")).toBe(370_00)
    expect(await behind.app.rows("settlements")).toEqual([])
    await partSays("Planned", "No day to pay it back.")
  })

  it("is skipped for good, until Undo", async () => {
    await putBehind(between(1_370_00, [late]))
    showPerson()
    await openPlan()
    await userEvent.click(plan.getByRole("button", { name: "Skip this one" }))
    await gone("Ravi pays back")
    await partSays("Planned", "No day to pay it back.")
    expect(message()).toBe("Ravi pays back skipped")
    expect(await balance("Ravi")).toBe(1_370_00)
    const { notice } = useNotice.getState()
    if (notice?.kind === "stored") notice.onUndo?.()
    await partSays("Planned", /Ravi pays back/)
  })
})

describe("Call it even", () => {
  const callIt = async () => {
    await press("Call it even")
    await expect.element(even).toBeVisible()
  }
  const send = () => userEvent.click(even.getByRole("button", { name: /^Call it even$/ }))

  it("makes an expense of it, and one Undo brings back all of it", async () => {
    await putBehind(between(1_370_00, [paysBack]))
    showPerson()
    await callIt()
    await says(even, /Ravi will not pay back ₹1,370/)
    await says(even, /Ends the ₹1,000 planned for Tue, 5 Jan\./)
    await expect.element(even.getByRole("radio", { name: "Other", exact: true })).toBeChecked()
    await userEvent.click(even.getByRole("radio", { name: "Food", exact: true }))
    await send()
    await gone("Call it even")
    expect(message()).toBe("Nothing is open with Ravi any more")
    expect(await behind.app.rows("transactions")).toMatchObject([
      { kind: "out", accountId: ravi, amount: 1_370_00, categoryId: categoryOf("Food").id },
    ])
    await pageSays("Nothing is open with Ravi.")
    await partSays("Planned", "Nothing is planned between you.")
  })

  it("makes income of what you owe", async () => {
    showPerson(idOf("Meena"))
    await callIt()
    await says(even, /You will not pay back ₹500 to Meena/)
    await send()
    await gone("Call it even")
    expect(await behind.app.rows("transactions")).toMatchObject([{ kind: "in", amount: 500_00 }])
  })

  it("shows the new amount when another device was first, and stores that one", async () => {
    showPerson()
    await callIt()
    await behind.app.saveEntry({
      ...{ id: idOf("since"), version: 0, kind: "move", accountId: ravi },
      ...{ toAccountId: idOf("Main bank"), amount: 370_00, date: "2026-12-25", note: "" },
      ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false },
    })
    await send()
    await says(even, /This was changed somewhere else in the meantime\./)
    await says(even, /Ravi will not pay back ₹1,000/)
    await send()
    await gone("Call it even")
    expect(await balance("Ravi")).toBe(0)
  })

  it("is stored once when the answer is lost", async () => {
    showPerson()
    await callIt()
    const { app, server } = behind
    server.on(moneyContracts.settlePerson, async (input) => {
      await app.settlePerson(input)
      throw new TypeError("no answer")
    })
    await send()
    await says(even, /The last try may have worked\./)
    server.on(moneyContracts.settlePerson, (input) => app.settlePerson(input))
    await userEvent.click(even.getByRole("button", { name: "Try again" }))
    await gone("Call it even")
    expect(await app.rows("transactions")).toHaveLength(1)
  })

  it("says so when the figures cannot be read", async () => {
    showPerson()
    await expect.element(button("Call it even")).toBeVisible()
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Busy just now."))
    await behind.client.resetQueries()
    await pageSays("Busy just now.")
    expect(field("Amount").query()).toBeNull()
  })
})
