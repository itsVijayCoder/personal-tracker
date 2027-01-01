import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { useEntryScreen } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { useAnswerOfToday } from "@/client/use-answer"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts as routes } from "@/modules/money/domain"
import { AllEntries } from "@/modules/money/ui"
import { type MoneySnapshot, safeToSpend, timelineContracts } from "@/modules/timeline/domain"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
} from "../../../../tests/fixtures/lists"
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
  open,
  pick,
  press,
  putBehind,
  saved,
  screenForEach,
  sheet,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyServer } from "../../../../tests/helpers/money-server"

const food = categoryOf("Food").id
const [card, bank] = [idOf("Everyday card"), idOf("Main bank")]
const by = { accountId: card, categoryId: food, date: "2026-12-25" } as const

const list = async (first: string | RegExp = /^Coffee/) => {
  open(
    <SearchParamsContext value={new URLSearchParams()}>
      <AllEntries />
    </SearchParamsContext>,
  )
  await expect.element(button(first)).toBeVisible()
}
const change = sheet("Change entry")
const search = (text: string) => userEvent.fill(page.getByRole("searchbox"), text)
const results = () => page.getByRole("status").first()

describe("the list of entries", () => {
  screenForEach({
    transactions: [
      entryRow("Coffee", { ...by, note: "Coffee", amount: 140_00, enteredAt: 9 }),
      entryRow("Shirt", { ...by, kind: "back", amount: 40_00, enteredAt: 8 }),
      entryRow("Salary", {
        kind: "in",
        accountId: bank,
        categoryId: categoryOf("Salary").id,
        date: "2026-12-24",
        amount: 9_000_00,
      }),
      entryRow("Lent", { kind: "move", toAccountId: idOf("Ravi"), date: "2026-12-23" }),
    ],
  })

  it("says of each day what was spent and what came in, less what came back", async () => {
    await list()
    await expect
      .element(page.getByRole("region", { name: "Today" }))
      .toHaveTextContent(
        "Today₹100 spentCoffee Food, Everyday card₹140Refund Food, Everyday card+₹40",
      )
    await expect
      .element(page.getByRole("region", { name: "Yesterday" }))
      .toHaveTextContent("Yesterday+₹9,000Salary Main bank+₹9,000")
    await expect.element(button("Coffee Food, Everyday card ₹140")).toBeVisible()
    await expect.element(button("Refund Food, Everyday card +₹40")).toBeVisible()
    await expect.element(button("Lent to Ravi Main bank to Ravi ₹200")).toBeVisible()
  })

  it("finds while it is typed, and adds up what it finds", async () => {
    await list()
    await search("food")
    await expect.element(results()).toHaveTextContent("2 entries, ₹100 spent")
    await search("140")
    await expect.element(results()).toHaveTextContent("1 entry, ₹140 spent")
    await search("zzz")
    await expect
      .element(results())
      .toHaveTextContent("Nothing matches. Try a shop, a category or an amount.")
  })

  it("gives nothing away while amounts are hidden, not even by finding one", async () => {
    setPreferences({ hidden: true })
    await list()
    expect(document.body.textContent).not.toMatch(/₹\d|140|spent|back/)
    await expect
      .element(page.getByRole("searchbox"))
      .toHaveAttribute("placeholder", "Shop or category")
    await search("140")
    await expect.element(results()).toHaveTextContent("Nothing matches. Try a shop or a category.")
    await search("coffee")
    await expect.element(results()).toHaveTextContent("1 entry")
  })

  it("says what to do when nothing was entered yet", async () => {
    await putBehind({ transactions: [] })
    open(
      <SearchParamsContext value={new URLSearchParams()}>
        <AllEntries />
      </SearchParamsContext>,
    )
    await expect.element(results()).toHaveTextContent("No entries yet. Add the first one with +.")
  })

  it("says why older ones did not come, and keeps those that are there", async () => {
    const many = Array.from({ length: 45 }, (_, at) =>
      entryRow(`e${String(at)}`, { ...by, note: `E${String(at)}`, enteredAt: at }),
    )
    await putBehind({ transactions: many })
    await list(/^E44/)
    behind.server.on(routes.entries, () => refuse("rule", "That did not work."))
    await press("Show older entries")
    await expect.element(page.getByRole("alert")).toHaveTextContent("That did not work.")
    await expect.element(button(/^E44/)).toBeVisible()
    behind.server = moneyServer(behind.app)
    await press("Try again")
    await expect.element(button(/^E4 /)).toHaveFocus()
    await expect.element(button("Show older entries")).not.toBeInTheDocument()
  })
})

describe("an entry that is opened", () => {
  const pets = categoryRow("Pets", { hidden: true, position: 40 })
  screenForEach({
    accounts: [
      accountRow("Main bank"),
      accountRow("Everyday card", { position: 1 }),
      accountRow("Old bank", { position: 2, closedAt: 9 }),
    ],
    balanceChecks: [
      checkRow("Main bank", 5_000_00),
      checkRow("Everyday card", 1_000_00),
      checkRow("Old bank", 0, { date: "2026-12-01" }),
    ],
    categories: [...startCategories, pets],
    transactions: [
      entryRow("Coffee", { ...by, note: "Coffee", amount: 140_00, enteredAt: 9 }),
      entryRow("Vet", { ...by, categoryId: pets.id, amount: 300_00, enteredAt: 8 }),
      entryRow("Old", {
        ...by,
        ...{ note: "Old", kind: "move", categoryId: null },
        ...{ accountId: idOf("Old bank"), toAccountId: bank, amount: 50_00 },
      }),
      entryRow("Old in", {
        ...{ ...by, note: "Old in", kind: "in", accountId: idOf("Old bank") },
        ...{ categoryId: categoryOf("Salary").id, amount: 50_00 },
      }),
    ],
  })

  it("is changed on the same screen, and Undo brings back what it was", async () => {
    await list()
    await press(/^Coffee/)
    await expect.element(change).toBeVisible()
    await amountIs("₹140")
    await expect.element(field("Note")).toHaveValue("Coffee")
    await expect.element(effect()).toHaveTextContent("Safe to spend stays the same.")
    await press("Delete last")
    await press("Save changes")
    await gone("Change entry")
    expect(message()).toBe("Entry changed")
    expect(await balance("Everyday card")).toBe(1_000_00 - 14_00 - 300_00)
    const { notice } = useNotice.getState()
    if (notice?.kind !== "stored") throw new Error("nothing was said")
    notice.onUndo?.()
    await expect.poll(() => balance("Everyday card")).toBe(1_000_00 - 140_00 - 300_00)
    await expect.element(button("Coffee Food, Everyday card ₹140")).toBeVisible()
  })

  it("is deleted, and Undo brings it back", async () => {
    await list()
    await press(/^Coffee/)
    await press("Delete")
    await gone("Change entry")
    expect(message()).toBe("Entry deleted")
    await expect.element(button(/^Coffee/)).not.toBeInTheDocument()
    const { notice } = useNotice.getState()
    if (notice?.kind !== "stored") throw new Error("nothing was said")
    notice.onUndo?.()
    await expect.element(button(/^Coffee/)).toBeVisible()
  })

  it("keeps a category that was hidden since, and shows which it is", async () => {
    await list()
    await press(/^Pets/)
    await expect.element(category("Pets")).toBeChecked()
    await userEvent.fill(field("Note"), "Vet")
    await press("Save changes")
    await gone("Change entry")
    expect(saved()).toMatchObject([{ categoryId: pets.id, note: "Vet" }])
    // A new entry cannot have it.
    await press(/^Coffee/)
    await expect.element(category("Food")).toBeChecked()
    await expect.element(category("Pets")).not.toBeInTheDocument()
  })

  it("says that a closed account is open again", async () => {
    await list()
    await press(/^Old in/)
    await press("Delete")
    await gone("Change entry")
    expect(message()).toBe("Entry deleted. Old bank is open again")
  })

  it("asks about nothing that was not changed, and sends nothing", async () => {
    await list()
    await press(/^Coffee/)
    await userEvent.keyboard("{Escape}")
    await gone("Change entry")
    await press(/^Coffee/)
    await press("Save changes")
    await gone("Change entry")
    expect(saved()).toEqual([])

    await press(/^Coffee/)
    await pick("Travel")
    await userEvent.keyboard("{Escape}")
    await expect.element(sheet("Throw these changes away?")).toBeVisible()
    await press("Throw them away")
    await gone("Change entry")
    await press(/^Coffee/)
    await expect.element(category("Food")).toBeChecked()
  })

  it("does not wait behind a lock unless it was changed", async () => {
    await list()
    await press(/^Coffee/)
    closeApp(behind.client, "locked")
    expect(useEntryScreen.getState()).toMatchObject({ open: false, draft: null })
  })

  it("knows after a lost answer that it is deleted already", async () => {
    await list()
    await press(/^Coffee/)
    behind.server.on(routes.removeEntry, async (input) => {
      await behind.app.removeEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Delete")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    behind.server = moneyServer(behind.app)
    await press("Delete")
    await gone("Change entry")
    expect(message()).toBe("Entry deleted")
  })

  it("is set back to what it was after a lost answer, and not left as it was sent", async () => {
    await list()
    await press(/^Coffee/)
    behind.server.on(routes.saveEntry, async (input) => {
      await behind.app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Delete last")
    await press("Save changes")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    behind.server = moneyServer(behind.app)
    expect(await balance("Everyday card")).toBe(1_000_00 - 14_00 - 300_00)
    await type("0")
    await amountIs("₹140")
    // It is as it was opened, but not as it is stored, so it is not thrown away in silence.
    await userEvent.keyboard("{Escape}")
    await expect.element(sheet("Throw these changes away?")).toBeVisible()
    await press("Keep writing")
    await press("Save changes")
    await expect.poll(message).toBe("Entry changed")
    await gone("Change entry")
    expect(await balance("Everyday card")).toBe(1_000_00 - 140_00 - 300_00)
  })

  it("is refused when another device deleted it, and nothing typed is lost", async () => {
    await list()
    await press(/^Coffee/)
    await behind.app.removeEntry({ id: idOf("Coffee"), version: 1 })
    await type("0")
    await press("Save changes")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("This was deleted somewhere else in the meantime.")
    await amountIs("₹1,400")
  })
})

describe("an entry of long ago", () => {
  // The bank gave ₹900 in October for what the loan gives Savings each month. Nobody paid the ₹500 yet
  // that wait since yesterday.
  const due = "2026-10-05"
  const [loan, savings] = [idOf("Bike loan"), idOf("Savings")]
  const last = "ffffffff-ffff-4fff-bfff-ffffffffffff"
  const move = { entryKind: "move", label: "move" } as const
  const lent = entryRow("Lent", {
    ...{ kind: "move", note: "Lent", accountId: bank, toAccountId: savings, amount: 900_00 },
    ...{ date: due, itemId: idOf("Monthly") },
  })
  screenForEach({
    balanceChecks: [
      ...["Everyday card", "Cash", "Savings", "Ravi"].map((name) => checkRow(name, 0)),
      checkRow("Main bank", 20_000_00, { date: "2026-09-25" }),
      checkRow("Bike loan", -1_200_00, { date: "2026-09-25" }),
    ],
    transactions: [lent],
    items: [
      itemRow("Monthly", {
        ...{ ...move, accountId: loan, toAccountId: savings, amount: 900_00, startsOn: due },
      }),
      // Of one day the first one by its id takes what is owed, so this one comes last.
      itemRow("Waits", {
        ...{ id: last, seriesId: last },
        ...{ ...move, toAccountId: loan, rule: { repeats: "once" }, startsOn: "2026-12-24" },
      }),
      itemRow("Loan payment", {
        ...{ entryKind: "move", label: "loan", rateBps: 0, toAccountId: loan, amount: 1_000_00 },
        ...{ rule: { repeats: "month", every: 1, day: 25 }, startsOn: "2026-10-25" },
      }),
    ],
    settlements: [
      settlementRow("Monthly", due, { transactionId: lent.id }),
      settlementRow("Waits", "2026-12-24", { itemId: last, result: "reopened" }),
    ],
  })
  beforeEach(async () => {
    const { clock } = behind.app
    for (const date of ["2026-11-06", "2026-12-06", "2026-12-25"] as const) {
      Object.assign(clock, { today: date, now: Date.parse(`${date}T06:30:00Z`) })
      await behind.app.assumeBills()
    }
  })

  /** What Home has, beside the list. */
  function Safe() {
    const home = useAnswerOfToday(timelineContracts.home, {})
    return <p data-testid="safe">{home.is === "there" && safeOf(home.data.snapshot)}</p>
  }
  const safeOf = (snapshot: MoneySnapshot) => String(safeToSpend(snapshot).raw / 100)
  const says = (amount: string) =>
    expect.poll(() => page.getByTestId("safe").query()?.textContent).toBe(amount)

  /** Says that the loan gave it, not the bank. */
  const correct = async () => {
    open(
      <SearchParamsContext value={new URLSearchParams()}>
        <Safe />
        <AllEntries />
      </SearchParamsContext>,
    )
    // Beside the ₹10,000 that always stay.
    await says("6100")
    await press(/Lent/)
    await press(/^From /)
    const from = page.getByRole("group", { name: "From", exact: true })
    await userEvent.click(from.getByRole("button", { name: /^Bike loan/ }).first())
    await userEvent.fill(field("Note"), "Lent by the loan")
    await press("Save changes")
  }
  const isStoredAsLent = async () =>
    (await behind.app.rows("transactions")).find(({ id }) => id === lent.id)

  it.each([
    ["before it was stored", false, "6100"],
    ["after it was stored", true, "6500"],
  ] as const)(
    "stays on the screen when the hosting stops the request %s, and is stored once",
    async (_, isStored, safe) => {
      const before = await behind.app.revision()
      behind.server.on(routes.saveEntry, async (input) => {
        if (isStored) await behind.app.saveEntry(input)
        const headers = { "content-type": "text/html" }
        return new Response("<h1>Worker exceeded resource limits</h1>", { status: 503, headers })
      })
      await correct()
      await expect
        .element(page.getByRole("alert").first())
        .toHaveTextContent("The app cannot be reached. Check the connection and try again.")
      await expect.element(change).toBeVisible()
      await expect.element(field("Note")).toHaveValue("Lent by the loan")
      await expect.element(button(/^From Bike loan/)).toBeVisible()
      await amountIs("₹900")
      expect(message()).toBeUndefined()
      // What is stored, and nothing of what was typed unless it was.
      await says(safe)
      expect(safeOf(await behind.app.snapshot())).toBe(safe)
      const accountId = isStored ? loan : bank
      expect(await isStoredAsLent()).toMatchObject({ accountId, version: isStored ? 2 : 1 })
      expect(await behind.app.revision()).toBe(before + Number(isStored))

      behind.server = moneyServer(behind.app)
      await press("Save changes")
      await gone("Change entry")
      await says("6500")
      expect(await isStoredAsLent()).toMatchObject({ accountId: loan, version: 2 })
      expect(await behind.app.revision()).toBe(before + 1)
    },
  )

  it("is shown as the server says, which knows the date that it paid", async () => {
    const { promise: held, resolve: answer } = Promise.withResolvers<undefined>()
    behind.server.on(routes.saveEntry, async (input) => {
      await held
      return behind.app.saveEntry(input)
    })
    await correct()
    // Until the answer the ₹500 are taken as over.
    await says("7000")
    answer(undefined)
    await gone("Change entry")
    await says("6500")
    expect(safeOf(await behind.app.snapshot())).toBe("6500")
  })
})
