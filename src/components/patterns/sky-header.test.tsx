import { expect, it } from "vitest"
import { page } from "vitest/browser"
import { show } from "../../../tests/helpers/show"
import { SkyHeader } from "./sky-header"

const views = [
  { name: "Spending", href: "/money" },
  { name: "Accounts", href: "/money/accounts" },
]

it("names the place and its open page, and leads to the others", async () => {
  show(
    <SkyHeader title="Money" views={views} current="/money/accounts">
      <p>What you have</p>
    </SkyHeader>,
  )
  await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Money")
  const links = page.getByRole("navigation", { name: "Money" }).getByRole("link")
  expect(links.elements().map((link) => link.textContent)).toEqual(["Spending", "Accounts"])
  expect(links.elements().map((link) => link.getAttribute("aria-current"))).toEqual([null, "page"])
  expect(document.title).toBe("Accounts · Personal tracker")
})

it("has the name of the place in the tab on its first page", () => {
  show(
    <SkyHeader title="Money" views={views} current="/money">
      <p>Spent this month</p>
    </SkyHeader>,
  )
  expect(document.title).toBe("Money · Personal tracker")
})
