import { env } from "cloudflare:workers"
import { afterAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import {
  type AccessStore,
  makeReportTouch,
  makeUnlockWithPin,
} from "../../src/modules/access/application"
import { accessContracts } from "../../src/modules/access/domain"
import { makeAccessReader, makeAccessStore } from "../../src/modules/access/infrastructure"
import { settingsContracts } from "../../src/modules/settings/domain"
import { makeSecrets } from "../../src/platform/crypto"
import { openDatabase } from "../../src/platform/database/open"
import { dump } from "./dump"
import { expectRefusal } from "./expect-refusal"
import { choosePin, forgetEverybody, Phone, start } from "./phone"

const { finishUnlock, lock, signOut, startUnlock, state, touch, unlockWithPin } = accessContracts
const { get: getSettings, save: saveSetting, undo } = settingsContracts
const second = 1000
const minute = 60 * second
const day = 24 * 60 * minute
const right = { pin: "482915" }
const wrong = { pin: "482916" }

let phone: Phone
let laptop: Phone

const isOpen = async (one = phone) => (await one.send(getSettings, {})).status === 200
const phoneRow = async () => {
  const { devices = [] } = await dump()
  return devices.find((row) => (row as { name: string }).name === "Ravi's phone")
}

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  phone = await Phone.new()
  await phone.setUp()
  laptop = await Phone.new(phone.fingerprint)
  await laptop.signIn()
  await choosePin(right.pin)
  await phone.send(lock, {})
})

/** The real ports, but the store lets something else happen first, as another request could. */
function between(
  step: "countTry" | "unlockWithPin" | "reportTouch",
  happens: () => Promise<unknown>,
) {
  const database = openDatabase(env)
  const store = makeAccessStore(database)
  const interrupted: AccessStore = {
    ...store,
    [step]: async (...given: never[]) => {
      await happens()
      return (store[step] as (...all: never[]) => unknown)(...given)
    },
  }
  const ports = {
    access: makeAccessReader(database),
    store: interrupted,
    secrets: makeSecrets(env.HMAC_KEY),
  }
  phone.change = (use) => ({
    ...use,
    access: {
      ...use.access,
      unlockWithPin: makeUnlockWithPin(ports),
      reportTouch: makeReportTouch(ports),
    },
  })
}

describe("the MPIN", () => {
  it("opens this device alone, for 90 days from now, with the same token", async () => {
    await laptop.send(lock, {})
    const token = phone.cookies.get("__Host-session") ?? ""
    phone.now += day
    const { status, cookies } = await phone.send(unlockWithPin, right)
    expect(status).toBe(200)
    expect(cookies).toEqual([
      expect.stringContaining(`__Host-session=${token}; Path=/; Max-Age=7776000;`),
    ])
    expect(await phoneRow()).toMatchObject({ expires_at: phone.now + 90 * day, wrong_pins: 0 })
    expect([await isOpen(), await isOpen(laptop)]).toEqual([true, false])
  })

  it("says how many tries are left, and is off after five wrong ones", async () => {
    for (const left of ["4", "3", "2", "1", "0"]) {
      expect(await phone.send(unlockWithPin, wrong)).toMatchObject({
        status: 422,
        body: { code: "rule", detail: { left } },
        cookies: [],
      })
    }
    expect((await phone.send(state, {})).body).toEqual({
      is: "locked",
      pinTriesLeft: 0,
      fingerprintFirst: true,
    })
    // The right one is too late, also tomorrow, and for as long as it takes.
    phone.now += day
    expect(await phone.send(unlockWithPin, right)).toMatchObject({
      status: 429,
      body: { code: "too_many", detail: { left: "0" } },
    })
    expect(await isOpen()).toBe(false)

    expect((await phone.unlock()).status).toBe(200)
    await phone.send(lock, {})
    expect((await phone.send(state, {})).body).toEqual({
      is: "locked",
      pinTriesLeft: 5,
      fingerprintFirst: true,
    })
    expect((await phone.send(unlockWithPin, right)).status).toBe(200)
  })

  it("compares five of ten that are sent at the same moment", async () => {
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => phone.send(unlockWithPin, wrong)),
    )
    const codes = answers.map(({ body }) => body.code).sort()
    expect(codes).toEqual([...Array<string>(5).fill("rule"), ...Array<string>(5).fill("too_many")])
    expect(await phoneRow()).toMatchObject({ wrong_pins: 5, unlocked_at: null })
  })

  it("has all its tries again after a right one", async () => {
    for (let count = 0; count < 4; count++) await phone.send(unlockWithPin, wrong)
    expect((await phone.send(unlockWithPin, right)).status).toBe(200)
    expect(await phoneRow()).toMatchObject({ wrong_pins: 0 })
  })

  it("comes first where that was chosen, which a locked page may know", async () => {
    await phone.send(unlockWithPin, right)
    const choose = (value: boolean) => ({ key: "fingerprintFirst", value }) as const
    onTestFinished(async () => {
      await laptop.send(settingsContracts.save, choose(true))
    })
    await phone.send(settingsContracts.save, choose(false))
    await phone.send(lock, {})
    expect((await phone.send(state, {})).body).toEqual({
      is: "locked",
      pinTriesLeft: 5,
      fingerprintFirst: false,
    })
  })

  it("is not compared when there is none, and no try is counted", async () => {
    await env.DB.prepare("DELETE FROM pins").run()
    await expectRefusal(
      () => phone.send(unlockWithPin, right),
      "There is no MPIN yet. Use your fingerprint.",
    )
    expect((await phone.send(state, {})).body).toEqual({
      is: "locked",
      pinTriesLeft: null,
      fingerprintFirst: true,
    })
  })

  it.each(["48291", "4829155", "48291a", "", "٤٨٢٩١٥"])(
    "is not %o, and no try is counted",
    async (pin) => {
      const before = await dump()
      expect((await phone.send(unlockWithPin, { pin })).status).toBe(422)
      expect(await dump()).toEqual(before)
    },
  )

  it("is stored so that the same digits look different each time", async () => {
    const hash = () => env.DB.prepare("SELECT hash FROM pins").first<string>("hash")
    const first = await hash()
    await choosePin(right.pin)
    expect(await hash()).not.toBe(first)
    expect(JSON.stringify(await dump())).not.toContain(right.pin)
  })
})

describe("between counting a try and unlocking", () => {
  it("a save from another device costs no second try and does not stop the unlock", async () => {
    await phone.send(unlockWithPin, wrong)
    const saved: number[] = []
    const save = async () => {
      const { status } = await laptop.send(saveSetting, { key: "sky", value: "sea" })
      saved.push(status)
    }
    between("unlockWithPin", save)
    expect((await phone.send(unlockWithPin, right)).status).toBe(200)
    expect(saved).toEqual([200])
    expect(await phoneRow()).toMatchObject({ wrong_pins: 0 })
    expect(await isOpen()).toBe(true)
  })

  it.each([
    ["changed", () => choosePin("739164")],
    ["removed", () => env.DB.prepare("DELETE FROM pins").run()],
  ])("an MPIN that is %s does not unlock", async (_, happens) => {
    between("unlockWithPin", happens)
    expect(await phone.send(unlockWithPin, right)).toMatchObject({
      status: 409,
      body: { code: "conflict" },
      cookies: [],
    })
    expect(await phoneRow()).toMatchObject({ unlocked_at: null, wrong_pins: 1 })
  })
})

describe("the fingerprint", () => {
  it("asks for the passkeys of the owner", async () => {
    expect((await phone.send(startUnlock, {})).body).toMatchObject({
      allowCredentials: [{ id: phone.fingerprint.credentialId, transports: ["internal"] }],
      userVerification: "required",
    })
  })

  it("opens the device with a new token, and the old one stops working", async () => {
    const old = phone.cookies.get("__Host-session") ?? ""
    await phone.send(unlockWithPin, wrong)
    phone.now += day
    expect((await phone.unlock()).status).toBe(200)
    expect(await phoneRow()).toMatchObject({
      unlocked_at: phone.now,
      wrong_pins: 0,
      expires_at: phone.now + 90 * day,
    })
    expect(await isOpen()).toBe(true)

    expect(phone.cookies.get("__Host-session")).not.toBe(old)
    phone.cookies.set("__Host-session", old)
    expect((await phone.send(getSettings, {})).status).toBe(401)
    expect((await dump()).devices).toHaveLength(2)
  })

  it("answers one challenge once, made on this device to unlock it", async () => {
    const { body } = await phone.send(startUnlock, {})
    const answer = await phone.fingerprint.use(body.challenge)
    await expectRefusal(
      () => laptop.send(finishUnlock, { answer }),
      "This took too long. Try again.",
    )
    expect((await phone.send(finishUnlock, { answer })).status).toBe(200)
    await phone.send(lock, {})
    await expectRefusal(
      () => phone.send(finishUnlock, { answer }),
      "This works once, and it was used before.",
      409,
    )
    expect(await isOpen()).toBe(false)
  })

  it("is not spent when something else is saved in between, so that it can be sent again", async () => {
    const { body } = await phone.send(startUnlock, {})
    const answer = await phone.fingerprint.use(body.challenge)
    phone.change = (use) => ({
      ...use,
      access: {
        ...use.access,
        finishUnlock: async (input, context) => {
          await laptop.send(saveSetting, { key: "sky", value: "dawn" })
          return use.access.finishUnlock(input, context)
        },
      },
    })
    expect((await phone.send(finishUnlock, { answer })).body).toMatchObject({ code: "busy" })
    phone.change = (use) => use
    expect((await phone.send(finishUnlock, { answer })).status).toBe(200)
  })
})

describe("staying unlocked", () => {
  beforeEach(() => phone.send(unlockWithPin, right))

  it("takes a report within the minute, and a touch within five", async () => {
    // Every 30 seconds, but the last touch was at the start.
    for (let gone = 30 * second; gone < 5 * minute; gone += 30 * second) {
      phone.now = start + gone
      expect((await phone.send(touch, { sinceTouch: gone })).status).toBe(200)
    }
    phone.now = start + 5 * minute - 1
    expect(await isOpen()).toBe(true)
    phone.now += 1
    expect(await isOpen()).toBe(false)
    expect((await phone.send(touch, { sinceTouch: 0 })).status).toBe(423)
  })

  it("goes on with a touch", async () => {
    for (let gone = 30 * second; gone <= 20 * minute; gone += 30 * second) {
      phone.now = start + gone
      await phone.send(touch, { sinceTouch: second })
    }
    expect(await isOpen()).toBe(true)
    phone.now += minute
    expect(await isOpen()).toBe(false)
  })

  it.each([-1, 0.5, "0", null])("is not for a touch %o ago", async (sinceTouch) => {
    const before = await dump()
    const answer = await phone.send(touch, { sinceTouch: sinceTouch as number })
    expect(answer).toMatchObject({ status: 422, body: { code: "invalid" } })
    expect(await dump()).toEqual(before)
  })

  it("is not brought back by a report that arrives after a lock", async () => {
    const locks = vi.fn(() => phone.send(lock, {}))
    between("reportTouch", locks)
    phone.now += 30 * second
    // Let in while it was still open. The lock comes in between.
    expect(await phone.send(touch, { sinceTouch: 0 })).toMatchObject({
      status: 423,
      body: { code: "locked" },
    })
    expect(locks).toHaveBeenCalledOnce()
    expect(await phoneRow()).toMatchObject({ unlocked_at: null })
    expect(await isOpen()).toBe(false)
  })
})

describe("a longer time to be away", () => {
  beforeEach(async () => {
    await laptop.send(saveSetting, { key: "lockAfter", value: 1 })
    await phone.unlock()
  })
  afterAll(async () => {
    await env.DB.prepare("UPDATE settings SET lock_after = 1").run()
  })
  const later = (time: number) => {
    phone.now = start + time
    laptop.now = start + time
  }

  it("does not open a device again whose time was over", async () => {
    laptop.now = start + minute - second
    await laptop.send(touch, { sinceTouch: 0 })
    later(minute)
    expect((await laptop.send(saveSetting, { key: "lockAfter", value: 5 })).status).toBe(200)
    expect(await isOpen()).toBe(false)
    expect(await isOpen(laptop)).toBe(true)
  })

  it("does not do so by Undo, nor after a shorter one in between", async () => {
    await laptop.send(saveSetting, { key: "lockAfter", value: 5 })
    const { body } = await laptop.send(saveSetting, { key: "lockAfter", value: 1 })
    laptop.now = start + minute - second
    await laptop.send(touch, { sinceTouch: 0 })
    later(minute)
    const undone = await laptop.send(undo, { changeId: body.changeId ?? "" })
    expect(undone.status).toBe(200)
    expect(await isOpen()).toBe(false)
  })

  it("leaves a device open whose time was not over", async () => {
    later(minute - second)
    await laptop.send(saveSetting, { key: "lockAfter", value: 5 })
    later(4 * minute)
    expect(await isOpen()).toBe(true)
  })
})

describe("signing out", () => {
  it("works on a locked device, forgets it and takes its cookie away", async () => {
    const old = phone.cookies.get("__Host-session") ?? ""
    const { status, cookies } = await phone.send(signOut, {})
    expect(status).toBe(200)
    expect(cookies).toEqual([expect.stringMatching("^__Host-session=; Path=/; Max-Age=0; ")])
    expect(await phoneRow()).toBeUndefined()
    phone.cookies.set("__Host-session", old)
    expect((await phone.send(state, {})).body).toEqual({ is: "signed_out", setUpOpen: false })
    expect(await isOpen(laptop)).toBe(true)
  })
})
