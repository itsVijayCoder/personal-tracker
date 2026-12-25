import { expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { rupees } from "@/shared/money"
import { show } from "../../../tests/helpers/show"
import { Amount } from "./amount"
import { AreaDot } from "./area-dot"
import { ListRow, RowDay } from "./list-row"

it("is a button when it does something, a link when it leads somewhere, and plain otherwise", async () => {
  const onPress = vi.fn()
  show(
    <>
      <ListRow title="Gym" note="Every month" onPress={onPress} />
      <ListRow title="Documents" href="/documents" />
      <ListRow title="Weight" value="78.4 kg" />
    </>,
  )
  await userEvent.click(page.getByRole("button", { name: "Gym Every month" }))
  expect(onPress).toHaveBeenCalledOnce()
  await expect
    .element(page.getByRole("link", { name: "Documents" }))
    .toHaveAttribute("href", "/documents")
  expect(page.getByRole("button").elements()).toHaveLength(1)
  expect(page.getByRole("link").elements()).toHaveLength(1)
})

it("gives a name to the day and to the colour of an area", async () => {
  show(
    <ListRow
      lead={
        <>
          <RowDay date="2026-12-29" />
          <AreaDot area="documents" />
        </>
      }
      title="Car insurance"
    />,
  )
  await expect.element(page.getByText("29 Dec")).toBeVisible()
  await expect.element(page.getByRole("img", { name: "Documents" })).toBeVisible()
})

it("keeps a sum of twelve digits whole on a narrow phone, beside a long name", async () => {
  await page.viewport(360, 640)
  show(
    <ListRow
      title="A very long name that somebody gave to a savings account"
      note="Main bank"
      value={<Amount value={rupees(-9_999_999_999.99)} />}
      onPress={() => undefined}
    />,
  )
  const row = page.getByRole("button").element()
  const sum = page.getByText("−₹9,99,99,99,999.99").element().getBoundingClientRect()
  expect(sum.height).toBeLessThan(30)
  expect(sum.right).toBeLessThanOrEqual(row.getBoundingClientRect().right)
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360)
  await page.viewport(390, 844)
})
