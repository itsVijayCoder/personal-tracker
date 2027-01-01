import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useHomeView } from "@/client/stores/home"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import { safeToSpend } from "@/modules/timeline/domain"
import { HomeScreen } from "@/modules/timeline/ui"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  checkRow,
  idOf,
  itemRow,
  startCategories,
  typeOf,
  useRow,
} from "../../../../tests/fixtures/lists"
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
import type { Start } from "../../../../tests/memory/world"

/* Christmas Day 2026, with payday on the 5th of January. */
const salary = itemRow("Salary", {
  ...{ amount: 80_000_00, entryKind: "in", label: "income", isMainIncome: true },
  ...{ startsOn: "2027-01-05", rule: { repeats: "month", every: 1, day: 5 } },
  categoryId: startCategories.find(({ name }) => name === "Salary")?.id ?? null,
})
const rent = (amount: number) =>
  itemRow("Rent", { amount, startsOn: "2026-12-29", rule: { repeats: "month", every: 1, day: 29 } })
const second = accountRow("Second bank", { position: 1 })
/** ₹5,000 here and ₹40,000 there, and a rent of ₹9,000 from the first one. */
const inside = {
  accounts: [accountRow("Main bank"), second],
  balanceChecks: [checkRow("Main bank", 5_000_00), checkRow("Second bank", 40_000_00)],
  items: [salary, rent(9_000_00)],
} satisfies Start
screenForEach(inside)

const stack = page.getByRole("region", { name: "Decisions" })
const words = () => (stack.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) => expect.poll(words, { timeout: 5000 }).toMatch(text)
const nothing = () => says("Nothing needs you")
const show = async (title: string) => {
  open(<HomeScreen />)
  await says(title)
}
const notice = () => {
  const { notice: now } = useNotice.getState()
  if (now?.kind !== "stored") throw new Error("nothing was stored")
  return now
}
const undo = () => notice().onUndo?.()
const safe = async () => safeToSpend((await behind.app.home()).snapshot).amount

describe("one account short", () => {
  it("opens a transfer that is filled in, and goes once that is stored", async () => {
    await show("Main bank runs short on Tuesday")
    await says("₹4,000 will be missing. You have it in Second bank.")
    const before = await safe()
    await press("Move money")
    await expect.element(sheet("Add")).toBeVisible()
    await amountIs("₹4,000")
    await expect.element(button(/^From Second bank/)).toBeVisible()
    await expect.element(button(/^To Main bank/)).toBeVisible()
    // Closed without saving, it still asks.
    await userEvent.keyboard("{Escape}")
    await gone()
    await says("Main bank runs short on Tuesday")
    await press("Move money")
    await press("Save ₹4,000")
    await gone()
    await nothing()
    expect(await balance("Main bank")).toBe(9_000_00)
    expect(await safe()).toBe(before)
  })

  it("is quiet after Got it, and comes back with Undo", async () => {
    await show("Main bank runs short on Tuesday")
    await press("Got it")
    await nothing()
    await expect.poll(message).toBe("Quiet unless it grows")
    undo()
    await says("Main bank runs short on Tuesday")
  })

  it("says in the same card how far that is below the cushion, and one answer is for both", async () => {
    await putBehind({
      ...inside,
      balanceChecks: [checkRow("Main bank", 5_000_00), checkRow("Second bank", 10_000_00)],
    })
    await show("Main bank runs short on Tuesday")
    await says("All together you are ₹4,000 below the ₹10,000 that you keep.")
    expect(words()).not.toContain("Short of your cushion")
    await press("Got it")
    await nothing()
    expect(await behind.app.rows("decisions")).toHaveLength(2)
    await nothing()
  })
})

describe("short of the cushion", () => {
  it("opens the day on the horizon, and asks on", async () => {
    await putBehind({ ...inside, items: [salary, { ...rent(38_000_00), accountId: second.id }] })
    await show("Short of your cushion on Tuesday")
    await press("See the bills")
    await expect.poll(() => useHomeView.getState().day).toBe(4)
    await press("Back to today")
    await says("Short of your cushion on Tuesday")
  })

  it.each<[string, DateKey, string]>([
    ["today", "2026-12-25", "today"],
    ["a day after the horizon", "2027-01-30", "on 30 Jan"],
  ])("opens the list of bills for %s, as Home has no such day", async (_, startsOn, when) => {
    const late = { ...salary, startsOn: "2027-02-05" } as const
    const once = itemRow("Rent", {
      ...{ amount: 38_000_00, accountId: second.id, startsOn, rule: { repeats: "once" } },
    })
    await putBehind({ ...inside, items: [late, once] })
    await show(`Short of your cushion ${when}`)
    await press("See the bills")
    expect(behind.went).toEqual(["/money/bills"])
    expect(useHomeView.getState().day).toBe(0)
  })

  it("shows no amount while they are hidden", async () => {
    await putBehind({ ...inside, items: [salary, { ...rent(38_000_00), accountId: second.id }] })
    setPreferences({ hidden: true })
    await show("Short of your cushion on Tuesday")
    expect(words()).not.toMatch(/\d,\d/)
  })
})

const films = itemRow("Films", {
  ...{ label: "subscription", amount: 499_00, startsOn: "2026-12-28" },
  ...{ rule: { repeats: "month", every: 1, day: 28 }, tracksUse: true },
  cancelUrl: "https://films.example/cancel",
})
const rich = {
  ...inside,
  balanceChecks: [checkRow("Main bank", 60_000_00), checkRow("Second bank", 0)],
}

describe("a subscription", () => {
  it("is cancelled here when its trial ends, with the page of its provider, and comes back", async () => {
    await putBehind({ ...rich, items: [salary, { ...films, trialEnds: "2026-12-28" }] })
    await show("The free trial of Films ends on Monday")
    const before = await safe()
    await press("Cancel it")
    await nothing()
    await expect.poll(message).toBe("Films ended here. Cancel it with the provider too")
    expect(notice().link).toEqual({
      ...{ label: "Open cancel page", href: "https://films.example/cancel" },
    })
    expect(await safe()).toBe(before + 499_00)
    undo()
    await says("The free trial of Films ends on Monday")
    expect(await safe()).toBe(before)
  })

  it("that is hardly used is kept for 90 days", async () => {
    const uses = (["2026-12-14", "2026-12-07", "2026-11-30"] as const).map((weekOf) =>
      useRow("Films", weekOf, 0),
    )
    await putBehind({ ...rich, items: [salary, films], usage: uses })
    await show("Films takes ₹499 on Monday")
    await says("Not used lately.")
    await press("Keep it")
    await nothing()
    await expect.poll(message).toBe("Films stays. Nothing asks for 90 days")
    expect(await behind.app.rows("decisions")).toMatchObject([{ quietUntil: "2027-03-25" }])
  })
})

describe("a loan that is paid off", () => {
  const pays = (name: string, amount: number) =>
    itemRow(`${name} payment`, {
      ...({ entryKind: "move", label: "loan", toAccountId: idOf(name) } as const),
      ...{ seriesId: idOf(name), amount, rateBps: 1200, startsOn: "2027-01-03", categoryId: null },
      rule: { repeats: "month", every: 1, day: 3 },
    })
  const loanRow = (name: string, position: number) =>
    accountRow(name, { position, typeId: typeOf("Loan").id })
  const loans = {
    accounts: [...rich.accounts, loanRow("Bike loan", 2), loanRow("Laptop loan", 3)],
    balanceChecks: [
      ...rich.balanceChecks,
      ...[checkRow("Bike loan", -90_000_00), checkRow("Laptop loan", 0)],
    ],
    items: [salary, pays("Bike loan", 4_000_00), pays("Laptop loan", 3_000_00)],
  } satisfies Start
  const payment = async (name: string) => (await behind.app.account(name)).payment

  it("moves its payment only when somebody says so, and back with Undo", async () => {
    await putBehind(loans)
    await show("Nothing is owed on Laptop loan any more")
    await says("Main bank then pays ₹7,000 a month for that one, and not ₹4,000.")
    expect(await payment("Bike loan")).toMatchObject({ amount: 4_000_00 })
    const before = await safe()
    await press("Move the payment")
    await nothing()
    await expect.poll(message).toBe("Bike loan gets ₹7,000 a month from its next payment on")
    expect(await payment("Bike loan")).toMatchObject({ amount: 7_000_00 })
    expect(await payment("Laptop loan")).toMatchObject({ stopped: true })
    expect(await safe()).toBe(before - 3_000_00)
    undo()
    await says("Nothing is owed on Laptop loan any more")
    expect(await safe()).toBe(before)
  })

  it("asks again with what is so by now when another device changed the next loan", async () => {
    await putBehind(loans)
    await show("Nothing is owed on Laptop loan any more")
    await behind.app.saveLoanPlan({
      ...{ loanId: idOf("Bike loan"), was: 4_000_00, now: 5_000_00 },
      ...{ payerId: idOf("Main bank"), from: "2027-01-03" },
    })
    await press("Move the payment")
    await expect.poll(message).toBe("This was changed somewhere else in the meantime.")
    await says("Main bank then pays ₹8,000 a month for that one, and not ₹5,000.")
    expect(await payment("Bike loan")).toMatchObject({ amount: 5_000_00 })
  })
})
