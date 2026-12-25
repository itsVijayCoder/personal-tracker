import { expect } from "vitest"
import { dump } from "./dump"
import type { Answer } from "./phone"

/** The request is refused with these words. No table changes and no cookie comes back. */
export async function expectRefusal(
  sending: () => Promise<Answer<unknown>>,
  message: string,
  status = 422,
): Promise<void> {
  const before = await dump()
  const answer = await sending()
  expect(answer).toMatchObject({ status, body: { message }, cookies: [] })
  expect(await dump()).toEqual(before)
}
