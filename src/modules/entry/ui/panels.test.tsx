import { afterEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { openEntryToChange } from "@/client/stores/entry"
import {
  accountRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  personRow,
} from "../../../../tests/fixtures/lists"
import {
  amount,
  behind,
  button,
  category,
  field,
  open as draw,
  press,
  screenForEach,
  start,
} from "../../../../tests/helpers/entry-screen"
import { tap } from "../../../../tests/helpers/touch"

/*
 * Each panel of the entry form is opened, closed and left in every way, on small and low windows and
 * with large text. Whoever acts keeps the focus, and what has it is in sight with the line around
 * it. The sheet moves only to show what opens, or the chip of what somebody was in.
 */

const [banks, card] = [["Main bank", "Second bank", "Third bank", "Fourth bank"], "Everyday card"]
const date = "2026-11-10"
screenForEach({
  accounts: [
    ...banks.map((name, position) => accountRow(name, { position })),
    cardRow(card, { position: 4 }),
    personRow("Ravi"),
  ],
  balanceChecks: [
    ...banks.map((name) => checkRow(name, 50_000_00, { date })),
    checkRow(card, -1_801_00, { date }),
    checkRow("Ravi", 0, { date }),
  ],
  // So that its bill is open, and a payment to it is asked about.
  transactions: [entryRow("Shoes", { accountId: idOf(card), amount: 500_00, date: "2026-12-18" })],
})
afterEach(async () => {
  document.documentElement.style.fontSize = ""
  document.body.style.fontFamily = ""
  await page.viewport(390, 844)
})

const one = (selector: string, inside: ParentNode = document) => {
  const found = inside.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`there is no ${selector}`)
  return found
}
const body = () => one('[data-slot="drawer-content"]')
const foot = () => button(/^(Save and next|Delete)$/).element().parentElement as HTMLElement
const space = () => one(`[id="${one("[data-panel]", body()).getAttribute("aria-controls") ?? ""}"]`)
/** What can be pressed in the panel. The keys are behind it, and nobody can get at them. */
const inside = () =>
  Array.from(
    space().querySelectorAll<HTMLElement>(
      "button, input:not([aria-hidden]), [role=radio], [role=switch]",
    ),
  ).filter((control) => getComputedStyle(control).visibility === "visible")
const chosen = () => {
  const all = inside()
  const found = all.find((one) => one.matches("[aria-pressed=true], [aria-checked=true]")) ?? all[0]
  if (found === undefined) throw new Error("nothing is open")
  return found
}
const place = () => body().scrollTop
const onIt = () => document.activeElement as HTMLElement
const chip = (name: RegExp) => button(name).element() as HTMLElement

/** The line that is drawn around what a keyboard is on, with the gap to it. */
const lineAround = (element: HTMLElement) => {
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(element)
  if (outlineStyle === "none") return 0
  return Math.max(0, parseFloat(outlineWidth) + parseFloat(outlineOffset))
}

interface Look {
  /** How much around it has to be in sight too. */
  room?: number
  /** A row that scrolls sideways may show a part of it. */
  isAcross?: boolean
}
/** What of it is out of sight, with the line around it, or nothing. */
function hidden(element: HTMLElement, { room = lineAround(element), isAcross }: Look = {}): string {
  const box = element.getBoundingClientRect()
  const over: string[] = []
  const add = (side: string, by: number) => {
    // Less than a point of the screen is nothing that anybody misses.
    if (by >= 1) over.push(`${by.toFixed(1)} ${side}`)
  }
  for (let around = element.parentElement; around !== null; around = around.parentElement) {
    if (around === body().parentElement) break
    if (getComputedStyle(around).overflow === "visible") continue
    const { left, top } = around.getBoundingClientRect()
    add("above", top - (box.top - room))
    add("below", box.bottom + room - (top + around.clientHeight))
    if (isAcross === true) continue
    add("to the left", left - (box.left - room))
    add("to the right", box.right + room - (left + around.clientWidth))
  }
  // It lies over the end of its own column only.
  const save = foot().getBoundingClientRect()
  if (!foot().contains(element) && box.right > save.left && box.left < save.right) {
    add("under Save", box.bottom + room - save.top)
  }
  return over.length === 0 ? "" : `hidden: ${over.join(", ")}`
}

/** What has the focus is something with a name, and in sight. */
const isFocusSeen = async (when: string, look?: Look) => {
  const on = onIt()
  const what = `${when}, on ${on.ariaLabel ?? on.textContent} `
  expect(on.matches("button, input, [role=radio], [role=switch], [role=textbox]"), what).toBe(true)
  await expect.element(page.elementLocator(on)).toHaveAccessibleName()
  expect.soft(what + hidden(on, look)).toBe(what)
}

/** With the Tab key. All that has the focus on the way is seen. */
const tabTo = async (target: HTMLElement) => {
  for (let step = 0; step < 60; step++) {
    const on = onIt()
    if (on === target) return
    const isBefore = (on.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
    await userEvent.tab({ shift: isBefore })
    // The other patterns have to bring their own room for the line.
    const isOurs = onIt().dataset.panel !== undefined || space().contains(onIt())
    await isFocusSeen(`on the way to ${target.textContent}`, {
      isAcross: true,
      ...(!isOurs && { room: 0 }),
    })
  }
  throw new Error(`no way to ${target.textContent}`)
}
const ways = {
  keyboard: {
    goTo: tabTo,
    act: (target: HTMLElement) =>
      userEvent.keyboard(target.role === "radio" ? "[Space]" : "{Enter}"),
  },
  finger: {
    // Somebody scrolls until all of it is there.
    goTo: (target: HTMLElement) => {
      if (hidden(target) !== "") target.scrollIntoView({ block: "center" })
    },
    act: tap,
  },
}
type Way = keyof typeof ways

const isOpen = (name: RegExp, is: boolean) =>
  expect.element(button(name)).toHaveAttribute("aria-expanded", String(is))

/** Opens a panel, with its chip or with something else. */
const open = async (way: Way, name: RegExp, opener = chip(name)) => {
  await ways[way].goTo(opener)
  const room = { room: 4 }
  const fits = hidden(space(), room) + hidden(opener, room) === ""
  const [at, height] = [place(), body().scrollHeight]
  await ways[way].act(opener)
  await isOpen(name, true)
  const what = `${String(name)} opened `
  await isFocusSeen(what)
  expect.soft(what + hidden(space())).toBe(what)
  // "Lend" takes a question away.
  if (fits && body().scrollHeight === height) {
    expect.soft(place(), `${what}where all was in sight`).toBe(at)
  }
  if (onIt() === opener) return
  expect.soft(hidden(opener), `${what}and took the focus from a chip in sight`).not.toBe("")
  if (opener === chip(name)) expect.soft(onIt(), what).toBe(chosen())
  else expect.soft(inside(), what).toContain(onIt())
}

/** Puts the focus on something outside of the panel, which stays open. */
const leaveFor = async (way: Way, target: HTMLElement) => {
  await ways[way].goTo(target)
  if (onIt() !== target) await ways[way].act(target)
}

/** Does something that may move neither the sheet nor the focus. */
const stays = async (what: string, act: () => Promise<unknown>, on = onIt()) => {
  const at = place()
  await act()
  expect.soft(onIt(), what).toBe(on)
  expect.soft(place(), what).toBe(at)
  await isFocusSeen(what, { isAcross: true })
}
/** A key that writes the amount closes what is open. */
const typeAmount = () => userEvent.keyboard("0{Backspace}")

const sizes = [
  { width: 360, height: 640 },
  { width: 390, height: 768 },
  { width: 844, height: 390 },
  { width: 1100, height: 600 },
].flatMap((size) => [100, 200].map((text) => ({ ...size, text })))

describe.each(sizes)("$width by $height, $text%", ({ width, height, text }) => {
  /** The form with an amount in it. A transfer goes to the card. */
  const begin = async (kind: "out" | "in" | "move") => {
    await page.viewport(width, height)
    document.documentElement.style.fontSize = `${String(text)}%`
    await start(kind)
    if (kind === "move") {
      await press(/^To /)
      await press(new RegExp(`^${card}`))
    }
    await userEvent.click(amount)
    await userEvent.keyboard("1000")
  }

  describe.each(["keyboard", "finger"] as const)("by %s", (way) => {
    const { goTo, act } = ways[way]

    it.each([
      { kind: "out", name: /^Paid with/, next: /^Repeat/ },
      { kind: "out", name: /^When/, next: /^Paid with/ },
      { kind: "out", name: /^Repeat/, next: /^When/ },
      { kind: "in", name: /^Into/, next: /^When/ },
      { kind: "move", name: /^From/, next: /^When/ },
      { kind: "move", name: /^To Everyday/, next: /^Repeat/ },
      { kind: "move", name: /^When/, next: /^Repeat/ },
      { kind: "move", name: /^Repeat/, next: /^From/ },
    ] as const)("$kind, $name", async ({ kind, name, next }) => {
      await begin(kind)
      await open(way, name)
      await goTo(chip(name))
      await stays("closed by its chip", () => act(chip(name)), chip(name))
      await isOpen(name, false)

      await open(way, name)
      await leaveFor(way, amount.element() as HTMLElement)
      await stays("closed from the amount", typeAmount)
      await isOpen(name, false)

      if (kind === "move") {
        await open(way, name)
        const bill = `[aria-label="This pays the bill of ${card}"]`
        await leaveFor(way, one(`${bill} [role=radio][tabindex="0"]`))
        await stays("closed from a question", typeAmount)
        await isOpen(name, false)
      }

      await open(way, name)
      const all = inside().filter(({ tabIndex }) => tabIndex === 0)
      if (way === "keyboard") for (const control of all) await tabTo(control)
      await leaveFor(way, field("Note").element() as HTMLElement)
      await stays("open beside the note", () => userEvent.keyboard("late"))
      await isOpen(name, true)

      // Straight to another one, and back.
      await open(way, next)
      await isOpen(name, false)
      await open(way, name)

      // A choice closes it. How often something repeats leaves it open, and then a key does.
      await goTo(chosen())
      await act(chosen())
      if (onIt() !== chip(name)) await typeAmount()
      await isOpen(name, false)
      expect.soft(onIt(), "closed with somebody in it").toBe(chip(name))
      await isFocusSeen("closed with somebody in it")
    })

    // With wide letters the words on Save take one more line, and "Lend" may begin a line itself.
    it.each([
      { letters: "its own", font: "" },
      { letters: "wide", font: "Verdana, sans-serif" },
    ])("Lend opens it at the people, with $letters letters", async ({ font }) => {
      document.body.style.fontFamily = font
      await begin("move")
      await open(way, /^To/, button("Lend").element() as HTMLElement)
      expect(`Ravi ${hidden(button(/^Ravi/).element() as HTMLElement)}`).toBe("Ravi ")
    })

    it("Payback of an expense that is changed has nothing but a switch", async () => {
      await page.viewport(width, height)
      document.documentElement.style.fontSize = `${String(text)}%`
      draw(null)
      const all = { show: "all", search: "", amounts: "shown" } as const
      const [shoes] = (await behind.app.entries(all)).entries
      if (shoes === undefined) throw new Error("there is no entry")
      openEntryToChange(shoes)
      await expect.element(amount).toBeVisible()
      // Nobody can touch a switch that is still on its way in.
      await Promise.all(document.getAnimations().map((animation) => animation.finished))
      await open(way, /^Payback/)
    })

    it("another kind closes it", async () => {
      await begin("out")
      await open(way, /^Repeat/)
      await leaveFor(way, category("Expense").element() as HTMLElement)
      if (way === "keyboard") await userEvent.keyboard("{ArrowRight}")
      else await tap(category("Income").element())
      await expect.element(category("Income")).toBeChecked()
      expect(onIt()).toBe(category("Income").element())
      await isFocusSeen("another kind")
    })
  })

  it("a question that comes back above a panel leaves a typed day in sight", async () => {
    await begin("move")
    await open("keyboard", /^When/)
    const day = page.getByLabelText("Another day")
    for (const typed of ["2026-11-11", "2026-12-24"]) {
      await userEvent.fill(day, typed)
      await expect.element(day).toHaveValue(typed)
      await isFocusSeen(`${typed} typed`)
    }
  })
})
