import { afterEach, expect, it } from "vitest"
import { setPreferences, usePreferences } from "@/components/preferences/preferences"
import { rupees } from "@/shared/money"
import { show } from "../../../tests/helpers/show"
import { useWriteAmount } from "./use-write-amount"

afterEach(() => {
  setPreferences(usePreferences.getInitialState())
})

it("hides an amount also in words that were begun before it was hidden", () => {
  let write: ReturnType<typeof useWriteAmount> = () => ""
  const Sends = () => {
    write = useWriteAmount()
    return null
  }
  show(<Sends />)
  // As a change holds it that is on its way, and says something once it is stored.
  const held = write
  expect(held(rupees(240))).toBe("₹240")
  setPreferences({ hidden: true })
  expect(held(rupees(240))).toBe("₹••••")
})
