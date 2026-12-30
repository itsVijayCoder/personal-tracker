import { afterEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts } from "@/modules/money/domain"
import { AskingGoals } from "@/modules/money/ui"
import { timelineContracts } from "@/modules/timeline/domain"
import { HomeScreen } from "@/modules/timeline/ui"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { runJob } from "../../../../tests/card-bills/play"
import {
  amountIs,
  balance,
  behind,
  button,
  field,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { answer } from "../../../../tests/helpers/money-server"
import { decisionContracts } from "../domain"

/*
 * Christmas Day 2026. The salary was due yesterday. The bill of the everyday card from the 20th is
 * ₹2,301: ₹1,801 that were owed on the 10th, and shoes of the 18th.
 */
const salary = itemRow("Salary", {
  ...{ amount: 80_000_00, entryKind: "in", label: "income", isMainIncome: true },
  ...{ categoryId: categoryOf("Salary").id, startsOn: "2026-12-24" },
  rule: { repeats: "month", every: 1, day: 24 },
})
const shoes = entryRow("Shoes", {
  ...{ accountId: idOf("Everyday card"), amount: 500_00, date: "2026-12-18", note: "Shoes" },
})
screenForEach({
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [
    checkRow("Main bank", 50_000_00, { date: "2026-12-20" }),
    checkRow("Everyday card", -1_801_00, { date: "2026-12-10" }),
  ],
  transactions: [shoes],
  items: [salary],
})

const salaryCard = "Salary was due yesterday"
const billCard = "Everyday card bill is ready"
const stack = page.getByRole("region", { name: "Decisions" })
/** Also while a sheet lies over it. */
const top = () =>
  document.querySelector(
    "[aria-label=Decisions] :is(article:not([aria-hidden]), [data-slot=done]) h2",
  )?.textContent
const topIs = (title: string) => expect.poll(top, { timeout: 5000 }).toBe(title)
const show = async (first = salaryCard) => {
  open(<HomeScreen />)
  await topIs(first)
}
const undo = () => {
  const { notice } = useNotice.getState()
  if (notice?.kind !== "stored" || notice.onUndo === null) throw new Error("nothing to undo")
  notice.onUndo()
}
/** Keeps an answer of the server back until it is let go. */
const hold = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  return {
    wait: promise,
    release: () => {
      resolve(undefined)
    },
  }
}

it("asks for nothing more than Home did", async () => {
  await show()
  expect(behind.server.asked(moneyContracts.lists)).toEqual([])
  expect(behind.server.asked(timelineContracts.home)).toHaveLength(1)
})

describe("an answer", () => {
  it("counts at once, is said once it is stored, and can be taken back", async () => {
    const { wait, release } = hold()
    behind.server.on(decisionContracts.putOff, async (input) => {
      await wait
      return behind.app.putOff(input)
    })
    await show()
    await press("Not yet")
    await topIs(billCard)
    expect(message()).toBeUndefined()
    release()
    await expect.poll(message).toBe("Asks again tomorrow")
    expect(await behind.app.rows("decisions")).toMatchObject([{ quietUntil: "2026-12-26" }])
    undo()
    await topIs(salaryCard)
  })

  it("brings the card back when it is refused, and says why", async () => {
    behind.server.on(decisionContracts.putOff, () => refuse("invalid", "That is not possible."))
    await show()
    await press("Not yet")
    await expect.poll(message).toBe("That is not possible.")
    await topIs(salaryCard)
  })

  it("counts beside another one of the same second", async () => {
    await show()
    await press("Not yet")
    await press("It matches")
    await topIs("Nothing needs you")
    await expect.poll(message).toBe("Everyday card bill confirmed")
    expect(await behind.app.rows("decisions")).toHaveLength(1)
    expect(await behind.app.rows("cardStatements")).toMatchObject([
      { statementDate: "2026-12-20", amount: 2_301_00, confirmed: true },
    ])
    await topIs("Nothing needs you")
  })

  it("that was given on another device takes the card away here", async () => {
    await show()
    await behind.app.putOff({
      cards: [{ key: `income:${salary.id}:2026-12-24`, until: "2026-12-26", amount: null }],
    })
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    await topIs(billCard)
  })
})

describe("it arrived", () => {
  it("opens an entry with what was expected, and the card goes once that is stored", async () => {
    await show()
    await press("It arrived")
    await amountIs("₹80,000")
    await expect.element(page.getByText("This is your Salary")).toBeVisible()
    await topIs(salaryCard)
    await press("Save ₹80,000")
    await gone()
    await topIs(billCard)
    expect(await balance("Main bank")).toBe(1_30_000_00)
    expect(await behind.app.rows("settlements")).toMatchObject([
      { itemId: salary.id, date: "2026-12-24", result: "paid" },
    ])
    expect(await behind.app.rows("transactions")).toContainEqual(
      expect.objectContaining({ note: "Salary", date: "2026-12-24", itemId: salary.id }),
    )
    undo()
    await topIs(salaryCard)
  })

  it("takes another amount for the same salary", async () => {
    await show()
    await press("It arrived")
    await amountIs("₹80,000")
    for (let digit = 0; digit < 5; digit++) await press("Delete last")
    await type("30000")
    await press("Save ₹30,000")
    await topIs(billCard)
    expect(await balance("Main bank")).toBe(80_000_00)
    expect(await behind.app.rows("settlements")).toHaveLength(1)
  })
})

it("says so when it was confirmed on another device while the entry is open", async () => {
  await show()
  await press("It arrived")
  await expect.element(sheet("Add")).toBeVisible()
  await amountIs("₹80,000")
  await behind.app.settle({ itemId: salary.id, date: "2026-12-24", result: "paid" })
  void behind.client.invalidateQueries()
  await expect
    .element(page.getByText("This was recorded already. You will find it under All entries."))
    .toBeVisible()
  await expect.element(button("Nothing to save")).toBeDisabled()
  await expect.element(button("Save and next")).toBeDisabled()
})

it("is not stored beside the answer of another device after a try that was lost", async () => {
  await show()
  await press("It arrived")
  await amountIs("₹80,000")
  behind.server.on(timelineContracts.settle, () => {
    throw new TypeError("no answer")
  })
  await press("Save ₹80,000")
  await expect.element(page.getByRole("alert").first()).toBeVisible()
  behind.server.on(timelineContracts.settle, answer(behind.app.settle))
  await behind.app.settle({ itemId: salary.id, date: "2026-12-24", result: "paid" })
  await behind.client.invalidateQueries()
  await press("Save ₹80,000")
  await expect.element(page.getByText(/^This was recorded already/).first()).toBeVisible()
  expect(await balance("Main bank")).toBe(1_30_000_00)
  expect(behind.server.asked(moneyContracts.saveEntry)).toEqual([])
})

it.each(["is listed as settled", "is so old that nobody lists it any more"])(
  "goes on when the try was stored though no answer came, and its date %s",
  async (what) => {
    await show()
    await press("It arrived")
    await amountIs("₹80,000")
    behind.server.on(timelineContracts.settle, async (input) => {
      await behind.app.settle(input)
      throw new TypeError("no answer")
    })
    await press("Save ₹80,000")
    await expect.element(page.getByRole("alert").first()).toBeVisible()
    behind.server.on(timelineContracts.settle, answer(behind.app.settle))
    if (what !== "is listed as settled") {
      behind.server.on(timelineContracts.home, async () => {
        const home = await behind.app.home()
        return { ...home, snapshot: { ...home.snapshot, items: [] } }
      })
      behind.server.on(timelineContracts.moneySnapshot, async () => ({
        ...(await behind.app.snapshot()),
        items: [],
      }))
    }
    await behind.client.invalidateQueries()
    await topIs(billCard)
    await press("Save ₹80,000")
    await gone()
    expect(await balance("Main bank")).toBe(1_30_000_00)
  },
)

it("stores what repeats when that was chosen after a stored try whose answer was lost", async () => {
  await show()
  await press("It arrived")
  await amountIs("₹80,000")
  behind.server.on(timelineContracts.settle, async (input) => {
    await behind.app.settle(input)
    throw new TypeError("no answer")
  })
  await press("Save ₹80,000")
  await expect.element(page.getByRole("alert").first()).toBeVisible()
  behind.server.on(timelineContracts.settle, answer(behind.app.settle))
  await behind.client.invalidateQueries()
  await press("Repeat No")
  await userEvent.click(page.getByRole("radio", { name: "Monthly" }))
  await press("Save ₹80,000")
  await gone()
  expect(await balance("Main bank")).toBe(1_30_000_00)
  expect(await behind.app.rows("transactions")).toHaveLength(2)
  expect(await behind.app.rows("items")).toHaveLength(2)
})

it("says where it is when the stored try was changed on another device meanwhile", async () => {
  await show()
  await press("It arrived")
  await amountIs("₹80,000")
  behind.server.on(timelineContracts.settle, async (input) => {
    await behind.app.settle(input)
    if (input.entry) await behind.app.saveEntry({ ...input.entry, note: "Pay", version: 1 })
    throw new TypeError("no answer")
  })
  await press("Save ₹80,000")
  await expect.element(page.getByRole("alert").first()).toBeVisible()
  behind.server.on(timelineContracts.settle, answer(behind.app.settle))
  await behind.client.invalidateQueries()
  await press("Save ₹80,000")
  await expect.element(page.getByText(/and was changed since/).first()).toBeVisible()
  await press("Save ₹80,000")
  await expect.element(page.getByText(/^The last try was saved/).first()).toBeVisible()
  expect(await balance("Main bank")).toBe(1_30_000_00)
})

describe("the amount of the real statement", () => {
  const bill = () => behind.server.asked(moneyContracts.confirmStatement)
  const amount = field("Amount on your statement")
  const openSheet = async (start?: () => void) => {
    await putBehind({
      accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
      balanceChecks: [
        checkRow("Main bank", 50_000_00),
        checkRow("Everyday card", -1_801_00, { date: "2026-12-10" }),
      ],
      transactions: [shoes],
    })
    start?.()
    await show(billCard)
    await press("Enter the amount")
    await expect.element(sheet("Everyday card bill")).toBeVisible()
  }

  it("takes the place of what the app counted", async () => {
    await openSheet()
    await press("Save")
    await expect.element(page.getByText("Enter an amount.")).toBeVisible()
    await userEvent.fill(amount, "2,400")
    await expect.element(page.getByText("On this bill?")).not.toBeInTheDocument()
    await press("Save")
    await topIs("Nothing needs you")
    await expect.poll(message).toBe("Everyday card bill saved")
    expect(bill()).toMatchObject([{ amount: 2_400_00, nextBill: [] }])
    expect(await balance("Everyday card")).toBe(-2_400_00)
  })

  it("asks which late charges are not on it when it is lower", async () => {
    await openSheet()
    await userEvent.fill(amount, "1801")
    const charge = page.getByRole("checkbox", { name: "Shoes, 18 Dec, ₹500" })
    await expect.element(charge).toBeChecked()
    await userEvent.click(charge)
    await press("Save")
    await topIs("Nothing needs you")
    expect(bill()).toMatchObject([{ amount: 1_801_00, nextBill: [shoes.id] }])
    // It goes on the next bill, and is owed as before.
    expect(await balance("Everyday card")).toBe(-2_301_00)
  })

  it("keeps what was typed when nobody wants to say which goal the payment came from", async () => {
    const card = { statementDay: 1, dueDay: 10, paidFromId: idOf("Savings") }
    await putBehind({
      accounts: [
        accountRow("Main bank"),
        accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
        cardRow("Everyday card", { position: 2, ...card }),
      ],
      balanceChecks: [
        checkRow("Main bank", 50_000_00),
        checkRow("Savings", 10_000_00, { date: "2026-11-30" }),
        checkRow("Everyday card", -801_00, { date: "2026-11-30" }),
      ],
      goals: [goalRow("Bike", { opening: 9_199_00 })],
    })
    await runJob(behind.app)
    expect(await balance("Savings")).toBe(9_199_00)
    open([<HomeScreen key="home" />, <AskingGoals key="asks" />])
    await topIs(billCard)
    await press("Enter the amount")
    const form = sheet("Everyday card bill")
    await userEvent.fill(amount, "1,801")
    await press("Save")
    const question = sheet("This comes out of Bike")
    await expect.element(question).toBeVisible()
    await userEvent.keyboard("{Escape}")
    await expect.element(question).not.toBeInTheDocument()
    await expect.element(form.getByText(/^Not saved\. Say which goal/)).toBeVisible()
    await expect.element(amount).toHaveValue("1,801")
    await topIs(billCard)

    await press("Save")
    await userEvent.click(question.getByRole("button", { name: "Save", exact: true }))
    await gone("Everyday card bill")
    await expect.poll(message).toBe("Everyday card bill saved")
    expect(await balance("Savings")).toBe(8_199_00)
  })

  it("stores nothing before it is known what may be missing", async () => {
    await openSheet(() => {
      behind.server.on(moneyContracts.lateCharges, () => refuse("busy", "The app is busy."))
    })
    await userEvent.fill(amount, "1801")
    await expect.element(page.getByText("The app is busy.")).toBeVisible()
    await press("Save")
    expect(bill()).toEqual([])
    behind.server.on(moneyContracts.lateCharges, behind.app.lateCharges)
    await press("Try again")
    await expect.element(page.getByText("On this bill?")).toBeVisible()
  })
})

it("a bill that was still waiting goes out today, unless another day is chosen", async () => {
  const rent = itemRow("Rent", {
    ...{ amount: 8_000_00, startsOn: "2026-12-15", categoryId: categoryOf("House").id },
    rule: { repeats: "once" },
  })
  await putBehind({
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 50_000_00, { date: "2026-12-20" })],
    items: [rent],
  })
  const { app } = behind
  const { now } = app.clock
  Object.assign(app.clock, { today: "2026-12-21", now: now - 4 * 86_400_000 })
  await app.settle({ itemId: rent.id, date: "2026-12-15", result: "reopened" })
  Object.assign(app.clock, { today: "2026-12-25", now })
  await show("Rent is still waiting")
  await press("It has gone out")
  await amountIs("₹8,000")
  await press("Save ₹8,000")
  await topIs("Nothing needs you")
  expect(await balance("Main bank")).toBe(42_000_00)
})

it("what is to be paid back asks once its day has come, and opens what is left of it", async () => {
  const plan = itemRow("Pay Ravi back", {
    ...({ entryKind: "move", label: "move" } as const),
    ...{ accountId: idOf("Main bank"), toAccountId: idOf("Ravi"), amount: 3_000_00, since: 1 },
    ...{ startsOn: "2026-12-24", rule: { repeats: "once" } },
  })
  await putBehind({
    accounts: [accountRow("Main bank"), personRow("Ravi")],
    balanceChecks: [
      checkRow("Main bank", 50_000_00, { date: "2026-12-20" }),
      checkRow("Ravi", -3_000_00, { date: "2026-12-20" }),
    ],
    items: [plan],
  })
  await show("Pay Ravi back was due yesterday")
  await press("It has gone out")
  await amountIs("₹3,000")
  await press("Save ₹3,000")
  await topIs("Nothing needs you")
  expect(await balance("Ravi")).toBe(0)
  expect(await behind.app.rows("transactions")).toMatchObject([
    { date: "2026-12-24", amount: 3_000_00, note: "Pay Ravi back" },
  ])
  expect(await behind.app.rows("settlements")).toEqual([])
})

describe("a payment that nobody was asked about", () => {
  afterEach(async () => {
    document.documentElement.style.fontSize = ""
    await page.viewport(390, 844)
  })

  const open = async (size: { width: number; height: number; text: number }) => {
    await page.viewport(size.width, size.height)
    document.documentElement.style.fontSize = `${size.text}%`
    const part = itemRow("Part of the bill", {
      ...{ entryKind: "move", label: "move", toAccountId: idOf("Everyday card"), amount: 1_000_00 },
      ...{ startsOn: "2026-12-24", rule: { repeats: "once" }, categoryId: null },
    })
    await putBehind({
      accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
      balanceChecks: [
        checkRow("Main bank", 50_000_00, { date: "2026-11-10" }),
        checkRow("Everyday card", -1_801_00, { date: "2026-11-10" }),
      ],
      transactions: [shoes],
      items: [part],
    })
    await runJob(behind.app)
    await show("Part of the bill is still waiting")
    await press("It has gone out")
    await amountIs("₹1,000")
  }

  it.each([
    { width: 390, height: 844, text: 100 },
    { width: 1100, height: 600, text: 100 },
    { width: 360, height: 640, text: 150 },
    { width: 390, height: 844, text: 200 },
    { width: 1100, height: 760, text: 200 },
  ])("shows its own day, which can be changed: $width by $height, $text%", async (size) => {
    await open(size)
    // The day decides which bill it can pay, so it is in sight before anything is said. With large
    // text somebody may have to scroll there, and then nothing lies over it.
    const isSeen = (name: string) =>
      expect
        .poll(() => {
          const day = button(name).query()
          if (day === null) return "not there"
          if (size.text > 100) day.scrollIntoView({ block: "center" })
          const { x, y, width, height } = day.getBoundingClientRect()
          const corners = [2, height - 2].map((down) =>
            document.elementFromPoint(x + width / 2, y + down),
          )
          return corners.every((top) => day.contains(top)) ? day.textContent : "covered"
        })
        .toContain(name.replace("When ", ""))
    await isSeen("When Yesterday")
    await press("When Yesterday")
    await press(/^Today/)
    await isSeen("When Today")
    await press("When Today")
    await press("Thu 24")
    const pays = page.getByRole("radiogroup", { name: "This pays the bill of Everyday card" })
    await userEvent.click(pays.first().getByRole("radio", { name: "No" }))
    await userEvent.click(pays.last().getByRole("radio", { name: "Yes" }))
    await isSeen("When Yesterday")
    await press("Save ₹1,000")
    await expect
      .poll(async () => {
        const rows = await behind.app.rows("transactions")
        return rows
          .filter(({ assumed, kind }) => kind === "move" && !assumed)
          .map(({ date }) => date)
      })
      .toEqual(["2026-12-24"])
  })

  it.each([
    { width: 390, height: 844, text: 100 },
    { width: 1100, height: 600, text: 100 },
    { width: 360, height: 640, text: 150 },
    { width: 390, height: 768, text: 200 },
    { width: 1100, height: 760, text: 200 },
    { width: 1280, height: 768, text: 200 },
  ])("shows a keyboard where it is: $width by $height, $text%", async (size) => {
    await open(size)
    /** Nothing lies over what the keyboard is on, as far as a row that scrolls sideways shows it. */
    const isSeen = () => {
      const on = document.activeElement
      const { left, right, top, bottom } = on?.getBoundingClientRect() ?? new DOMRect()
      const middle = (Math.max(left, 0) + Math.min(right, size.width)) / 2
      return [top + 2, bottom - 2].every((y) => on?.contains(document.elementFromPoint(middle, y)))
    }
    const goTo = async (name: string | RegExp) => {
      for (let step = 0; step < 40; step++) {
        if (document.activeElement === button(name).query()) return
        await userEvent.tab()
        await expect.poll(isSeen).toBe(true)
      }
      throw new Error(`no way to ${String(name)}`)
    }
    await goTo(/^From/)
    await userEvent.keyboard("{Enter}")
    await expect.element(button(/^Main bank/)).toBeInTheDocument()
    expect(isSeen()).toBe(true)
    await goTo(/^Main bank/)
    await userEvent.keyboard("{Enter}")
    await expect.poll(() => document.activeElement === button(/^From/).query()).toBe(true)
    expect(isSeen()).toBe(true)
    await goTo("Repeat No")
    await userEvent.keyboard("{Enter}")
    await expect.element(page.getByRole("radiogroup", { name: "Repeats" })).toBeInTheDocument()
    expect(isSeen()).toBe(true)
    await goTo("When Yesterday")
    await userEvent.keyboard("{Enter}")
    await expect.element(button(/^Today/)).toBeInTheDocument()
    expect(isSeen()).toBe(true)
    await goTo(/^Today/)
    await userEvent.keyboard("{Enter}")
    await expect.poll(() => document.activeElement === button("When Today").query()).toBe(true)
    await expect.poll(isSeen).toBe(true)
  })

  it.each([
    { width: 360, height: 640, text: 100 },
    { width: 390, height: 768, text: 200 },
    { width: 1100, height: 760, text: 200 },
  ])("stays where somebody types: $width by $height, $text%", async (size) => {
    await open(size)
    await press("When Yesterday")
    const note = page.getByRole("textbox", { name: "Note" })
    await userEvent.click(note)
    const place = () => note.element().getBoundingClientRect().top
    const before = place()
    await userEvent.keyboard("late")
    await expect.poll(() => (note.element() as HTMLInputElement).value).toContain("late")
    expect(place()).toBe(before)
  })

  it("shows the days once they are asked for, also in a low window", async () => {
    await open({ width: 1100, height: 600, text: 100 })
    await press("When Yesterday")
    await expect
      .poll(() => {
        const day = button(/^Today/).query()
        const { left, right, bottom } = day?.getBoundingClientRect() ?? new DOMRect()
        return day?.contains(document.elementFromPoint((left + right) / 2, bottom - 2))
      })
      .toBe(true)
  })
})

it("writes no amount while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  await show()
  await expect.element(button("It arrived")).toBeVisible()
  expect(stack.element().textContent).not.toMatch(/₹[\d,]/)
})
