import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { makeRemovePasskey } from "../../src/modules/access/application"
import { accessContracts } from "../../src/modules/access/domain"
import { makeAccessReader } from "../../src/modules/access/infrastructure"
import { settingsContracts } from "../../src/modules/settings/domain"
import { makeCommitter } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { type Authenticator, makeAuthenticator } from "./authenticator"
import { dump } from "./dump"
import { expectRefusal } from "./expect-refusal"
import { forgetEverybody, Phone, start } from "./phone"
import { origin } from "./requests"

const {
  addPasskey,
  devices,
  finishFresh,
  lock,
  passkeys,
  removePasskey,
  setPin,
  signOutDevice,
  startAddPasskey,
  startFresh,
  unlockWithPin,
} = accessContracts
const { get: getSettings, save: saveSetting } = settingsContracts
const minute = 60_000

/** Ravi's phone and laptop, both open, with the same passkey. */
let phone: Phone
let laptop: Phone

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  phone = await Phone.new()
  await phone.setUp()
  // Set-up leaves a permission for the first MPIN. These tests start without one.
  phone.cookies.delete("__Host-grant")
  laptop = await Phone.new(phone.fingerprint)
  await laptop.signIn()
})

const isOpen = async (one: Phone) => (await one.send(getSettings, {})).status === 200
const inputFor = async (other: Authenticator) => {
  const { body } = await phone.send(startAddPasskey, {})
  return { answer: await other.add(body.challenge), name: "Tablet" }
}
async function addAnother(): Promise<Authenticator> {
  const other = await makeAuthenticator(origin)
  await phone.confirm()
  expect((await phone.send(addPasskey, await inputFor(other))).status).toBe(200)
  return other
}
const passkeyIds = async () =>
  Object.fromEntries((await phone.send(passkeys, {})).body.map(({ id, name }) => [name, id]))

describe("a fresh check", () => {
  it("allows one thing on this device", async () => {
    await phone.confirm()
    laptop.cookies.set("__Host-grant", phone.cookies.get("__Host-grant") ?? "")
    expect((await laptop.send(setPin, { pin: "482915" })).body).toMatchObject({
      code: "needs_fresh",
    })
    expect((await phone.send(setPin, { pin: "482915" })).status).toBe(200)
    expect((await phone.send(setPin, { pin: "739164" })).body).toMatchObject({
      code: "needs_fresh",
    })
  })

  it("allows one of two things that are sent at the same moment", async () => {
    await phone.confirm()
    const answers = await Promise.all(
      ["482915", "739164"].map((pin) => phone.send(setPin, { pin })),
    )
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1)
    // Also when the second one was let in before the first was stored.
    await phone.confirm()
    phone.interrupt("access", "setPin", () => phone.send(setPin, { pin: "482915" }))
    expect((await phone.send(setPin, { pin: "739164" })).body).toMatchObject({ code: "busy" })
  })

  it("is over after five minutes", async () => {
    await phone.confirm()
    // Kept open meanwhile, as the page does.
    for (let gone = minute / 2; gone < 5 * minute; gone += minute / 2) {
      phone.now = start + gone
      await phone.send(accessContracts.touch, { sinceTouch: 0 })
    }
    phone.now = start + 5 * minute - 1
    expect((await phone.send(setPin, { pin: "111111" })).status).toBe(422)
    phone.now += 1
    expect((await phone.send(setPin, { pin: "482915" })).body).toMatchObject({
      code: "needs_fresh",
    })
  })

  it("does not take the answer to an unlock, and an unlock does not take its answer", async () => {
    const { body } = await phone.send(accessContracts.startUnlock, {})
    const answer = await phone.fingerprint.use(body.challenge)
    await expectRefusal(() => phone.send(finishFresh, { answer }), "This took too long. Try again.")
    const fresh = await phone.send(startFresh, {})
    const other = { answer: await phone.fingerprint.use(fresh.body.challenge) }
    await expectRefusal(
      () => phone.send(accessContracts.finishUnlock, other),
      "This took too long. Try again.",
    )
  })
})

describe("the MPIN", () => {
  it("is chosen, unlocks, and is replaced by the next one", async () => {
    for (const pin of ["482915", "739164"]) {
      await phone.confirm()
      expect((await phone.send(setPin, { pin })).status).toBe(200)
      await phone.send(lock, {})
      expect((await phone.send(unlockWithPin, { pin })).status).toBe(200)
    }
    await phone.send(lock, {})
    expect((await phone.send(unlockWithPin, { pin: "482915" })).status).toBe(422)
    expect((await dump()).pins).toHaveLength(1)
  })

  it.each(["111111", "123456", "987654"])("is not %s, and the check stays good", async (pin) => {
    await phone.confirm()
    await expectRefusal(
      () => phone.send(setPin, { pin }),
      "This MPIN is too easy to guess. Choose another one.",
    )
    expect((await phone.send(setPin, { pin: "482915" })).status).toBe(200)
  })
})

describe("passkeys", () => {
  it("are listed with their last use, and without their keys", async () => {
    expect((await phone.send(passkeys, {})).body).toEqual([
      { id: expect.any(String) as string, name: "Ravi's phone", lastUsedAt: start },
    ])
  })

  it("can be added after a fresh check, and then sign in", async () => {
    const tablet = await Phone.new(await addAnother())
    expect((await tablet.signIn()).status).toBe(200)
  })

  it("are not added without a fresh check, nor twice", async () => {
    const input = await inputFor(await makeAuthenticator(origin))
    await expectRefusal(
      () => phone.send(addPasskey, input),
      "Confirm with your fingerprint first.",
      403,
    )
    await phone.confirm()
    const same = await inputFor(phone.fingerprint)
    await expectRefusal(() => phone.send(addPasskey, same), "This passkey is there already.")
  })

  it("are offered to the browser, so that it makes no second one on the same device", async () => {
    expect((await phone.send(startAddPasskey, {})).body.excludeCredentials).toMatchObject([
      { id: phone.fingerprint.credentialId },
    ])
  })

  it("can be removed after a fresh check, which signs out nobody", async () => {
    const other = await addAnother()
    const { "Ravi's phone": first = "" } = await passkeyIds()
    await expectRefusal(
      () => phone.send(removePasskey, { id: first }),
      "Confirm with your fingerprint first.",
      403,
    )
    await phone.confirm()
    expect((await phone.send(removePasskey, { id: first })).status).toBe(200)
    expect([await isOpen(phone), await isOpen(laptop)]).toEqual([true, true])
    expect((await (await Phone.new(phone.fingerprint)).signIn()).status).toBe(422)
    expect((await (await Phone.new(other)).signIn()).status).toBe(200)
  })

  it("never go down to none", async () => {
    const { "Ravi's phone": last = "" } = await passkeyIds()
    await phone.confirm()
    await expectRefusal(
      () => phone.send(removePasskey, { id: last }),
      "This is your last passkey. Add another one first.",
    )
    // One that is gone already is no reason to refuse.
    expect((await phone.send(removePasskey, { id: crypto.randomUUID() })).status).toBe(200)
  })

  describe("when two devices remove the last two", () => {
    let removeFirst: () => Promise<{ status: number; body: object }>
    let removeSecond: typeof removeFirst

    beforeEach(async () => {
      await addAnother()
      const { "Ravi's phone": first = "", Tablet: second = "" } = await passkeyIds()
      await phone.confirm()
      await laptop.confirm()
      removeFirst = () => phone.send(removePasskey, { id: first })
      removeSecond = () => laptop.send(removePasskey, { id: second })
    })

    it("one stays, though the second had read that there were two", async () => {
      const database = openDatabase(env)
      const passkeysThen = async () => {
        const all = await makeAccessReader(database).passkeys()
        laptop.change = (use) => use
        expect((await removeFirst()).status).toBe(200)
        return all
      }
      const late = makeRemovePasskey({
        access: { passkeys: passkeysThen },
        commit: makeCommitter(database),
      })
      laptop.change = (use) => ({ ...use, access: { ...use.access, removePasskey: late } })
      expect((await removeSecond()).body).toMatchObject({ code: "busy" })
      // The browser asks again, and is told why it cannot be.
      expect((await removeSecond()).body).toMatchObject({
        message: "This is your last passkey. Add another one first.",
      })
      expect((await dump()).passkeys).toHaveLength(1)
    })

    it("one stays when both ask at the same moment", async () => {
      const answers = await Promise.all([removeFirst(), removeSecond()])
      expect(answers.filter(({ status }) => status === 200)).toHaveLength(1)
      expect((await dump()).passkeys).toHaveLength(1)
    })
  })
})

describe("devices", () => {
  it("are listed with their last use, the one that asks among them", async () => {
    laptop.now += 30_000
    await laptop.send(accessContracts.touch, { sinceTouch: 0 })
    const id = expect.any(String) as string
    expect((await phone.send(devices, {})).body).toEqual([
      { id, name: "Another device", lastUsedAt: laptop.now, current: false },
      { id, name: "Ravi's phone", lastUsedAt: start, current: true },
    ])
  })

  const idOf = async (name: string) =>
    (await phone.send(devices, {})).body.find((one) => one.name === name)?.id ?? ""

  it("can be signed out from another one, once or twice", async () => {
    const id = await idOf("Another device")
    expect((await phone.send(signOutDevice, { id })).status).toBe(200)
    expect((await phone.send(signOutDevice, { id })).status).toBe(200)
    expect((await laptop.send(getSettings, {})).status).toBe(401)
    expect(await isOpen(phone)).toBe(true)
  })

  it("store nothing when they are signed out while they save", async () => {
    const id = await idOf("Another device")
    laptop.change = (use) => ({
      ...use,
      settings: {
        ...use.settings,
        save: async (input, context) => {
          await phone.send(signOutDevice, { id })
          return use.settings.save(input, context)
        },
      },
    })
    const { settings } = await dump()
    const choice = { key: "sky", value: "sea" } as const
    expect((await laptop.send(saveSetting, choice)).body).toMatchObject({ code: "busy" })
    laptop.change = (use) => use
    // The browser sends it again, and is not let in.
    expect((await laptop.send(saveSetting, choice)).status).toBe(401)
    expect((await dump()).settings).toEqual(settings)
  })
})
