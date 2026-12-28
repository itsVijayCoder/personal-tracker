import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { accessContracts } from "../../src/modules/access/domain"
import { settingsContracts } from "../../src/modules/settings/domain"
import { dump } from "./dump"
import { expectRefusal } from "./expect-refusal"
import { choosePin, forgetEverybody, Phone } from "./phone"

const {
  codesSaved,
  finishRecovery,
  finishSetUp,
  lock,
  newCodes,
  setPin,
  startRecovery,
  startSetUp,
  state,
} = accessContracts
const minute = 60_000
const notACode = "This is not one of your recovery codes."

let phone: Phone
let codes: string[]
/** Has none of the owner's passkeys. */
let other: Phone

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  phone = await Phone.new()
  codes = (await phone.setUp()).body.codes
  await choosePin("482915")
  other = await Phone.new()
})

const settingsOf = async (one: Phone) => (await one.send(settingsContracts.get, {})).status
const code = () => codes[2] ?? ""

describe("recovery codes", () => {
  it("are eight different ones, and the database cannot tell them", async () => {
    expect(new Set(codes).size).toBe(8)
    for (const one of codes) expect(one).toMatch(/^([2-9A-HJ-NP-Z]{4} ){3}[2-9A-HJ-NP-Z]{4}$/)
    const stored = await dump()
    expect(stored.recovery_codes).toHaveLength(8)
    for (const one of codes) {
      expect(JSON.stringify(stored)).not.toContain(one)
      expect(JSON.stringify(stored)).not.toContain(one.replaceAll(" ", ""))
    }
  })

  it("work once they are typed, in whatever way", async () => {
    const typed = ` ${code().toLowerCase().replaceAll(" ", "-")}`
    expect((await other.send(startRecovery, { code: typed })).status).toBe(200)
  })

  it.each(["", "2222 2222 2222 2222", "TEST TEST TEST TEST", "€"])(
    "are not %o, and no row is written",
    (wrong) => expectRefusal(() => other.send(startRecovery, { code: wrong }), notACode),
  )
})

describe("recovering", () => {
  it("leaves one new passkey, this device and eight new codes", async () => {
    await phone.confirm()
    const { status, body } = await other.recover(code())
    expect(status).toBe(200)
    expect(body.codes).toHaveLength(8)
    expect(body.codes.filter((one) => codes.includes(one))).toEqual([])

    const after = await dump()
    expect(after.passkeys).toMatchObject([
      { credential_id: other.fingerprint.credentialId, name: "New phone" },
    ])
    expect(after.devices).toMatchObject([{ name: "New phone", wrong_pins: 0 }])
    expect(after.pins).toEqual([])
    expect(after.recovery_codes).toHaveLength(8)
    // The one for this device, to choose an MPIN. Those of others are gone.
    expect(
      after.grants?.filter((row) => (row as { kind: string }).kind !== "set-up"),
    ).toMatchObject([{ kind: "fresh", device_id: (after.devices?.[0] as { id: string }).id }])
    expect(await settingsOf(other)).toBe(200)
    expect(await settingsOf(phone)).toBe(401)
    // Nor does the old passkey sign anybody in.
    expect((await (await Phone.new(phone.fingerprint)).signIn()).status).toBe(422)
    expect((await (await Phone.new(other.fingerprint)).signIn()).status).toBe(200)
  })

  it("keeps the code when it is given up halfway", async () => {
    const before = await dump()
    await other.send(startRecovery, { code: code() })
    for (const table of ["passkeys", "devices", "pins", "recovery_codes", "used_once"]) {
      expect((await dump())[table]).toEqual(before[table])
    }
    expect(await settingsOf(phone)).toBe(200)
    expect((await (await Phone.new()).recover(code())).status).toBe(200)
  })

  it("spends every old code", async () => {
    await other.recover(code())
    const late = await Phone.new()
    for (const one of codes) {
      await expectRefusal(() => late.send(startRecovery, { code: one }), notACode)
    }
  })

  describe("by two people with the same code", () => {
    let late: Phone
    const inputs = new Map<Phone, Parameters<typeof finishRecovery.input.parse>[0]>()

    beforeEach(async () => {
      late = await Phone.new()
      for (const one of [other, late]) {
        const { body } = await one.send(startRecovery, { code: code() })
        inputs.set(one, { answer: await one.fingerprint.add(body.challenge), name: "New phone" })
      }
    })
    const finish = (one: Phone) => one.send(finishRecovery, inputs.get(one) as never)

    async function expectOneOwner() {
      const { passkeys, devices, recovery_codes } = await dump()
      expect([passkeys, devices, recovery_codes].map((rows) => rows?.length)).toEqual([1, 1, 8])
    }

    it("works for the one who is first", async () => {
      late.interrupt("access", "finishRecovery", () => finish(other))
      expect((await finish(late)).body).toMatchObject({ code: "busy" })
      // The browser sends the same again.
      await expectRefusal(() => finish(late), "Enter the recovery code again.")
      expect(await settingsOf(other)).toBe(200)
      await expectOneOwner()
    })

    it("works for one when both finish at the same moment", async () => {
      const answers = await Promise.all([finish(other), finish(late)])
      expect(answers.filter(({ status }) => status === 200)).toHaveLength(1)
      await expectOneOwner()
    })
  })

  it("opens a device that is locked and has lost its passkey", async () => {
    await phone.send(lock, {})
    const lost = phone.cookies
    for (const [name, value] of lost) other.cookies.set(name, value)
    expect((await other.recover(code())).status).toBe(200)
    expect((await dump()).devices).toHaveLength(1)
    expect((await other.send(state, {})).body).toEqual({ is: "unlocked", missing: "pin" })
  })

  it("needs its own grant, for ten minutes", async () => {
    const { body } = await other.send(startRecovery, { code: code() })
    const input = { answer: await other.fingerprint.add(body.challenge), name: "New phone" }
    const again = "Enter the recovery code again."
    const stranger = await Phone.new()
    await expectRefusal(() => stranger.send(finishRecovery, input), again)
    other.now += 10 * minute
    await expectRefusal(() => other.send(finishRecovery, input), again)
  })

  it("is not possible with a fresh check, nor set-up with a recovery grant", async () => {
    await phone.confirm()
    const { body } = await other.send(startRecovery, { code: code() })
    const input = { answer: await other.fingerprint.add(body.challenge), name: "New phone" }
    await expectRefusal(() => phone.send(finishRecovery, input), "Enter the recovery code again.")
    await expectRefusal(
      () => other.send(finishSetUp, { ...input, timeZone: "UTC" }),
      "This app is set up already.",
    )
  })

  it.each([
    ["without a checked fingerprint", { verified: false }],
    ["from another page", { origin: "https://elsewhere.test" }],
  ])("is refused when the passkey answers %s, and keeps the code", async (_, different) => {
    const { body } = await other.send(startRecovery, { code: code() })
    const answer = await other.fingerprint.add(body.challenge, different)
    await expectRefusal(
      () => other.send(finishRecovery, { answer, name: "New phone" }),
      "This passkey was not accepted. Try again.",
    )
    expect((await other.recover(code())).status).toBe(200)
  })

  it("is not possible with the set-up code, which does nothing after set-up", async () => {
    await expectRefusal(() => other.send(startRecovery, { code: env.SET_UP_CODE }), notACode)
    await expectRefusal(
      () => other.send(startSetUp, { code: env.SET_UP_CODE }),
      "This app is set up already.",
    )
    await other.recover(code())
    const late = await Phone.new()
    await expectRefusal(
      () => late.send(startSetUp, { code: env.SET_UP_CODE }),
      "This app is set up already.",
    )
  })
})

describe("what is still missing after set-up", () => {
  const missing = async () => (await phone.send(state, {})).body

  it("is the MPIN, then saved codes, then money, then nothing", async () => {
    await env.DB.prepare("DELETE FROM pins").run()
    expect(await missing()).toEqual({ is: "unlocked", missing: "pin" })
    // Making the passkey was the check. The MPIN needs no second one.
    expect((await phone.send(setPin, { pin: "739164" })).status).toBe(200)
    expect(await missing()).toEqual({ is: "unlocked", missing: "codes" })
    expect((await phone.send(newCodes, {})).body).toMatchObject({ code: "needs_fresh" })

    await phone.confirm()
    const { body } = await phone.send(newCodes, {})
    expect(body.codes.filter((one) => codes.includes(one))).toEqual([])
    expect(await missing()).toEqual({ is: "unlocked", missing: "codes" })
    expect((await phone.send(codesSaved, { version: body.version })).status).toBe(200)
    // Nobody had said what there is yet. Whoever comes back after that is done goes straight in.
    expect(await missing()).toEqual({ is: "unlocked", missing: "accounts" })
    await env.DB.prepare("UPDATE settings SET tracking_since = '2026-12-01'").run()
    expect(await missing()).toEqual({ is: "unlocked", missing: null })
  })

  it("is saved codes again after new ones, and saving is said about the ones on the screen", async () => {
    const { body } = await (async () => {
      await phone.confirm()
      return phone.send(newCodes, {})
    })()
    const laptop = await Phone.new(phone.fingerprint)
    await laptop.signIn()
    await laptop.confirm()
    const newer = await laptop.send(newCodes, {})
    await expectRefusal(
      () => phone.send(codesSaved, { version: body.version }),
      "These codes were replaced by newer ones.",
      409,
    )
    expect((await laptop.send(codesSaved, { version: newer.body.version })).status).toBe(200)
  })

  it("takes the place of the old codes, which stop working", async () => {
    await phone.confirm()
    const { body } = await phone.send(newCodes, {})
    await expectRefusal(() => other.send(startRecovery, { code: code() }), notACode)
    expect((await other.recover(body.codes[0] ?? "")).status).toBe(200)
  })
})

describe("losing every passkey and code", () => {
  it("is over with scripts/lost-everything.sql, which keeps all records", async () => {
    await phone.send(settingsContracts.save, { key: "cover", value: false })
    await phone.confirm()
    const { settings } = await dump()
    await forgetEverybody()

    const left = Object.entries(await dump()).filter(([, rows]) => rows.length > 0)
    expect(left.map(([name]) => name)).toEqual([
      "account_types",
      "categories",
      "changes",
      "data_state",
      "settings",
    ])
    expect((await dump()).settings).toEqual(settings)
    expect(await settingsOf(phone)).toBe(401)
    expect((await other.setUp()).status).toBe(200)
    expect(await settingsOf(other)).toBe(200)
  })
})
