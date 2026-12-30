import { expect, it, vi } from "vitest"
import { makeNowhere } from "./container"
import { runMoney } from "./made-up-money"
import { runAhead } from "./run-ahead"

const run = () => {
  const nowhere = makeNowhere()
  const finishUse = vi.spyOn(nowhere.passkeys, "finishUse")
  const commit = vi.spyOn(nowhere.commit, "commit")
  return { done: runAhead([], nowhere), finishUse, commit }
}

it("asks for nothing that Cloudflare refuses while a Worker starts", async () => {
  const random = vi.spyOn(crypto, "getRandomValues")
  const newId = vi.spyOn(crypto, "randomUUID")
  await run().done
  expect(random).not.toHaveBeenCalled()
  expect(newId).not.toHaveBeenCalled()
})

it("lets nobody in with the passkey that it makes up", async () => {
  const { done, finishUse } = run()
  await done
  expect(finishUse).toHaveBeenCalledOnce()
  await expect(finishUse.mock.results[0]?.value).rejects.toMatchObject({ code: "rule" })
})

it("goes all the way through a commit", async () => {
  const { done, commit } = run()
  await done
  expect(commit).toHaveBeenCalledOnce()
  await expect(commit.mock.results[0]?.value).resolves.toEqual({ changeId: null })
})

it("builds what checks the input of each route", async () => {
  const input = { safeParse: vi.fn() }
  await runAhead([{ input }], makeNowhere())
  expect(input.safeParse).toHaveBeenCalledOnce()
})

it("pays the made-up bills in every way, so that nothing of it runs first in a request", async () => {
  const commit = vi.fn().mockResolvedValue({ changeId: null })
  await runMoney({ commit })
  // Two entries by themselves, one for a card, one for a bill, what a friend is paid back, another day
  // for that and its end, the real statement of the card, and a balance.
  expect(commit).toHaveBeenCalledTimes(11)
  // The two jobs, which find nothing to do.
  expect(commit.mock.calls.slice(9).map(([changes]) => changes as unknown)).toEqual([[], []])
})
