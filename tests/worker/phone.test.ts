import { SQLiteSelectBase } from "drizzle-orm/sqlite-core"
import { expect, it, vi } from "vitest"
import { containerAt, start } from "./phone"

it("writes no statement again for a request, like the Worker itself", () => {
  const prepare = vi.spyOn(SQLiteSelectBase.prototype, "prepare")
  containerAt(start)
  expect(prepare).not.toHaveBeenCalled()
})
