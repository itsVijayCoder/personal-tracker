import { QueryClientProvider } from "@tanstack/react-query"
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { screenForEach } from "../../../tests/helpers/entry-screen"
import { show } from "../../../tests/helpers/show"
import { Shell } from "./shell"

screenForEach()

it.each([
  ["/", "Expense"],
  ["/money", "Expense"],
  ["/money/income", "Income"],
  ["/money/plan", "Expense"],
])("on %s a new entry opens as %s", async (path, kind) => {
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <PathnameContext value={path}>
        <Shell>{null}</Shell>
      </PathnameContext>
    </QueryClientProvider>,
  )
  await userEvent.click(page.getByRole("button", { name: /^Add/ }))
  await expect.element(page.getByRole("radio", { name: kind, exact: true })).toBeChecked()
})
