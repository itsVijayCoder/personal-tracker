import { useState } from "react"
import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { AccountPicker } from "./account-picker"
import { DayPicker } from "./day-picker"
import { Keypad } from "./keypad"
import { PanelChips } from "./panel-chips"

const accounts = Array.from({ length: 9 }, (_, index) => ({
  id: `${index}`,
  name: `Account ${index}`,
  icon: "bank" as const,
  colour: "blue" as const,
  note: "₹5",
}))

const onKey = vi.fn()
const onNew = vi.fn()

function Screen() {
  const [open, setOpen] = useState<"account" | "when" | null>(null)
  const [account, setAccount] = useState("0")
  const [date, setDate] = useState<`${number}-${number}-${number}`>("2026-12-25")
  const [typed, onType] = useState<string>()
  return (
    <>
      <p>Above</p>
      <PanelChips
        open={open}
        onOpen={setOpen}
        rest={
          <Keypad
            onKey={(key) => {
              onKey(key)
              setOpen(null)
            }}
          />
        }
        panels={[
          {
            id: "account",
            label: "Paid with",
            value: `Account ${account}`,
            width: 1.25,
            content: (close) => (
              <AccountPicker
                label="Paid with"
                accounts={accounts}
                value={account}
                onPick={(id) => {
                  setAccount(id)
                  close()
                }}
                onNew={onNew}
              />
            ),
          },
          {
            id: "when",
            label: "When",
            value: date,
            width: 0.85,
            content: (close) => (
              <DayPicker
                {...{ typed, onType }}
                value={date}
                today="2026-12-25"
                onPick={setDate}
                onDone={close}
              />
            ),
          },
        ]}
      />
      <button>Below</button>
    </>
  )
}
const chip = (name: RegExp) => page.getByRole("button", { name })
const paidWith = chip(/^Paid with/)
const button = (name: string) => page.getByRole("button", { name, exact: true })
const place = () => button("Below").element().getBoundingClientRect().top

it("shares one space of 204 between the keys and the choices, so that nothing moves", async () => {
  show(<Screen />)
  const before = place()
  const panel = () => page.getByRole("group", { name: "Paid with" }).element()
  for (const name of [/^Paid with/, /^When/]) {
    await userEvent.click(chip(name))
    await expect.element(chip(name)).toHaveAttribute("aria-expanded", "true")
    expect(place()).toBe(before)
    await expect.element(button("5")).not.toBeInTheDocument()
  }
  await userEvent.click(paidWith)
  await expect.element(chip(/^When/)).toHaveAttribute("aria-expanded", "false")
  expect(panel().getBoundingClientRect().height).toBe(204)
  // The same chip again brings back the keys.
  await userEvent.click(paidWith)
  await expect.element(button("5")).toBeVisible()
  expect(place()).toBe(before)
})

it("closes with a choice, and gives the focus back to its chip", async () => {
  show(<Screen />)
  await userEvent.click(paidWith)
  await expect.element(button("Account 0 ₹5")).toHaveAttribute("aria-pressed", "true")
  button("Account 3 ₹5").element().focus()
  await userEvent.keyboard("{Enter}")
  await expect.element(paidWith).toHaveTextContent("Paid with Account 3")
  await expect.element(paidWith).toHaveAttribute("aria-expanded", "false")
  expect(document.activeElement).toBe(paidWith.element())
})

it("hears the keys of a computer while something else is open, and comes back to the amount", async () => {
  show(<Screen />)
  await userEvent.click(chip(/^When/))
  await userEvent.keyboard("7")
  expect(onKey).toHaveBeenCalledExactlyOnceWith("7")
  await expect.element(button("5")).toBeVisible()
})

it("leaves the focus where somebody types a day", async () => {
  show(<Screen />)
  await userEvent.click(chip(/^When/))
  const field = page.getByLabelText("Another day")
  for (let step = 0; step < 12 && document.activeElement !== field.element(); step++) {
    await userEvent.tab()
  }
  const left = vi.fn()
  field.element().addEventListener("blur", left)
  // The parts stand in the order of this computer, and each of these is a day both ways round.
  await userEvent.keyboard("11112026")
  await expect.element(field).toHaveValue("2026-11-11")
  expect(left).not.toHaveBeenCalled()
})

it("offers a new account at the end of the list", async () => {
  show(<Screen />)
  await userEvent.click(paidWith)
  const all = page.getByRole("group", { name: "Paid with" }).getByRole("button").elements()
  expect(all.at(-1)).toHaveTextContent("New account or card")
  await userEvent.click(button("New account or card"))
  expect(onNew).toHaveBeenCalledOnce()
})
