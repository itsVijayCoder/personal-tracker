import { beforeAll, beforeEach, expect, it, vi } from "vitest"
import { accessContracts } from "../../src/modules/access/domain"
import { choosePin, forgetEverybody, Phone } from "./phone"

/*
 * `pnpm check:limits`. Cloudflare stops a request at 10 ms of processor time on the free plan. This
 * measures how long sign-in and unlocking take from start to end, so with their waiting for the
 * database, and that is never less than the processor time on this computer.
 *
 * It says nothing about the first request of a new copy of the Worker, which is several times
 * slower: two rounds warm up, and only then it measures. That is what `check-first-run` in
 * `pnpm build` is for. And Cloudflare's machines are slower than this one. The real numbers come
 * from the test Worker.
 */

const { startSignIn, finishSignIn, startUnlock, finishUnlock, lock, unlockWithPin } =
  accessContracts
const target = 5
const pin = "482915"
/** Each device sends one request in a round, as the clock counts in whole milliseconds. */
const devices = 20
const rounds = 12

const phones: Phone[] = []
beforeAll(async () => {
  await forgetEverybody()
  const first = await Phone.new()
  await first.setUp()
  await choosePin(pin)
  for (let index = 0; index < devices; index++) phones.push(await Phone.new(first.fingerprint))
})
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
})

/** The clock of the runtime stands still until something was waited for. */
async function now() {
  await new Promise((resolve) => setTimeout(resolve, 1))
  return performance.now()
}

/** The middle time of one request, over all rounds but the first two, which only warm up. */
async function measure<T>(
  prepare: (phone: Phone) => Promise<T>,
  send: (phone: Phone, prepared: T) => Promise<{ status: number }>,
) {
  const times: number[] = []
  for (let round = 0; round < rounds; round++) {
    const ready: [Phone, T][] = []
    for (const phone of phones) ready.push([phone, await prepare(phone)])
    const statuses = new Set<number>()
    const start = await now()
    for (const [phone, prepared] of ready) statuses.add((await send(phone, prepared)).status)
    times.push(((await now()) - start) / devices)
    expect([...statuses]).toEqual([200])
  }
  return times.slice(2).sort((a, b) => a - b)[(rounds - 2) / 2] ?? Infinity
}

const requests = {
  "sign in": () =>
    measure(
      async (phone) => {
        phone.cookies.clear()
        const { body } = await phone.send(startSignIn, {})
        return { answer: await phone.fingerprint.use(body.challenge), name: "A device" }
      },
      (phone, input) => phone.send(finishSignIn, input),
    ),
  "unlock with the fingerprint": () =>
    measure(
      async (phone) => {
        await phone.send(lock, {})
        const { body } = await phone.send(startUnlock, {})
        return { answer: await phone.fingerprint.use(body.challenge) }
      },
      (phone, input) => phone.send(finishUnlock, input),
    ),
  "unlock with the MPIN": () =>
    measure(
      (phone) => phone.send(lock, {}),
      (phone) => phone.send(unlockWithPin, { pin }),
    ),
}

it.each(Object.entries(requests))(
  `takes less than ${target} ms on a warm Worker to %s`,
  async (name, run) => {
    const time = await run()
    console.info(`${time.toFixed(2)} ms to ${name}, on a warm Worker of this computer`)
    expect(time).toBeLessThan(target)
  },
)
