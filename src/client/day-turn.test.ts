import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { followDays } from "./day-turn"
import { makeQueryClient } from "./query-client"

const minute = 60_000

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it("reads everything again when another day begins where the owner lives", async () => {
  // Ten minutes before midnight in India.
  vi.setSystemTime(new Date("2026-12-25T18:20:00Z"))
  const client = makeQueryClient()
  const read = vi.spyOn(client, "invalidateQueries").mockResolvedValue()
  const stop = followDays(client, "Asia/Kolkata")
  await vi.advanceTimersByTimeAsync(9 * minute)
  expect(read).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1.5 * minute)
  expect(read).toHaveBeenCalledTimes(1)
  // The clock of a device can be a little fast, and then the server was still in the old day.
  await vi.advanceTimersByTimeAsync(2 * minute)
  expect(read).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(23 * 60 * minute)
  expect(read).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(60 * minute)
  expect(read).toHaveBeenCalledTimes(4)
  stop()
  await vi.advanceTimersByTimeAsync(48 * 60 * minute)
  expect(read).toHaveBeenCalledTimes(4)
})
