import { expect } from "vitest"
import type { MoneyApp } from "../memory/money-app"

/** Only what was stored last can be undone. Nothing is stored when it is another thing. */
export async function expectTooLate(
  app: Pick<MoneyApp, "undo" | "revision">,
  saved: { changeId: string | null },
): Promise<void> {
  const before = await app.revision()
  // After a day it is too late for anything.
  await expect(app.undo(saved)).rejects.toThrow(
    /^(Something else was changed since, so this cannot be undone|Too late to undo)\.$/,
  )
  expect(await app.revision()).toBe(before)
}
