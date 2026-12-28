import { useState } from "react"
import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { Switch } from "@/components/ui/switch"
import { show } from "../../../tests/helpers/show"
import { ChoiceRow } from "./choice-row"
import { SettingRow } from "./setting-row"

function Nudge() {
  const [on, setOn] = useState(false)
  return (
    <SettingRow
      title="Evening nudge"
      note="At 9 pm"
      control={<Switch checked={on} onCheckedChange={setOn} />}
    />
  )
}

it("names its control, says more about it, and answers to a tap on the name", async () => {
  show(<Nudge />)
  const control = page.getByRole("switch", { name: "Evening nudge" })
  await expect.element(control).toHaveAccessibleDescription("At 9 pm")
  await expect.element(control).not.toBeChecked()
  await userEvent.click(page.getByText("Evening nudge"))
  await expect.element(control).toBeChecked()
  await userEvent.keyboard("{Tab}")
  await userEvent.keyboard(" ")
})

it("leaves each choice its own name", async () => {
  const options = [
    { value: "full", label: "Full" },
    { value: "calm", label: "Calm" },
  ]
  const choices = <ChoiceRow label="Movement" value="full" onChange={vi.fn()} options={options} />
  show(<SettingRow title="Movement" control={choices} />)
  await expect.element(page.getByRole("radiogroup", { name: "Movement" })).toBeVisible()
  const radios = page.getByRole("radio")
  await expect.element(radios.first()).toHaveAccessibleName("Full")
  await expect.element(radios.last()).toHaveAccessibleName("Calm")
})

it("shows the current value, and opens more when there is no control", async () => {
  const onPress = vi.fn()
  show(<SettingRow title="Locks after" value="1 minute" onPress={onPress} />)
  await userEvent.click(page.getByRole("button", { name: "Locks after 1 minute" }))
  expect(onPress).toHaveBeenCalledOnce()
})

it("has its control at the edge, and what is wrong below both", () => {
  const row = (error?: string) => (
    <SettingRow title="Card bill" note="Has this been paid?" control={<i>Yes</i>} error={error} />
  )
  show(row())
  const control = () => page.getByText("Yes", { exact: true }).element().getBoundingClientRect()
  const edge = document.querySelector("[data-slot=setting]")?.getBoundingClientRect()
  expect(control().right).toBeCloseTo(edge?.right ?? 0)
  show(row("Say yes or no."))
  expect(control().right).toBeCloseTo(edge?.right ?? 0)
  const alert = page.getByRole("alert").element().getBoundingClientRect()
  expect(alert.top).toBeGreaterThanOrEqual(control().bottom)
})
