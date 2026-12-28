import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { accessContracts } from "../../src/modules/access/domain"
import { moneyContracts } from "../../src/modules/money/domain"
import { settingsContracts } from "../../src/modules/settings/domain"
import { makeContainer } from "../../src/server/container"
import { newId } from "../../src/shared/id"
import { dump } from "./dump"
import { expectRefusal } from "./expect-refusal"
import { choosePin, forgetEverybody, Phone, start } from "./phone"

const { startSetUp, finishSetUp } = accessContracts
const code = env.SET_UP_CODE
const minute = 60_000
let phone: Phone

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  phone = await Phone.new()
})

const answerTo = async (challenge: string, different = {}) => ({
  answer: await phone.fingerprint.add(challenge, different),
  name: "Ravi's phone",
  timeZone: "Asia/Kolkata",
})

describe("becoming the owner", () => {
  it("stores the owner, the passkey, the device and the time zone in one commit", async () => {
    const before = await dump()
    const { body } = await phone.send(startSetUp, { code })
    const berlin = { ...(await answerTo(body.challenge)), timeZone: "Europe/Berlin" }
    const finished = await phone.send(finishSetUp, berlin)
    expect(finished).toMatchObject({ status: 200, body: { version: 1 } })

    const after = await dump()
    expect(after.owner).toMatchObject([{ id: "owner", version: 1, codes_saved_at: null }])
    expect(after.passkeys).toMatchObject([
      { credential_id: phone.fingerprint.credentialId, name: "Ravi's phone", sign_count: 0 },
    ])
    expect(after.devices).toMatchObject([
      {
        name: "Ravi's phone",
        unlocked_at: start,
        wrong_pins: 0,
        expires_at: start + 90 * 24 * 60 * minute,
      },
    ])
    expect(after.settings).toMatchObject([{ time_zone: "Europe/Berlin" }])
    expect(after.used_once).toHaveLength(3)
    expect(after.recovery_codes).toHaveLength(8)
    // One commit for the code, one for the rest.
    const revision = ({ data_state: rows }: typeof after) =>
      (rows?.[0] as { revision: number }).revision
    expect(revision(after) - revision(before)).toBe(2)
  })

  it("signs the device in and leaves it open", async () => {
    await phone.setUp()
    expect((await phone.send(settingsContracts.get, {})).status).toBe(200)
  })

  it("takes the code however it was typed", async () => {
    const typed = ` ${code.toLowerCase().replaceAll(" ", "-")} `
    expect((await phone.send(startSetUp, { code: typed })).status).toBe(200)
  })

  it("can be given up halfway and started again", async () => {
    await phone.send(startSetUp, { code })
    expect((await (await Phone.new()).setUp()).status).toBe(200)
  })
})

describe("the cookies", () => {
  it("hold tokens that no script and no other site can use, and the answers do not", async () => {
    const started = await phone.send(startSetUp, { code })
    const finished = await phone.send(finishSetUp, await answerTo(started.body.challenge))
    const token = "[\\w-]{43}"
    const rest = "HttpOnly; Secure; SameSite=Lax$"
    expect(started.cookies).toEqual([
      expect.stringMatching(`^__Host-grant=${token}; Path=/; Max-Age=600; ${rest}`),
    ])
    expect(finished.cookies).toEqual([
      expect.stringMatching(`^__Host-session=${token}; Path=/; Max-Age=7776000; ${rest}`),
      // Making the passkey was a check of the person, so the MPIN needs no second one.
      expect.stringMatching(`^__Host-grant=${token}; Path=/; Max-Age=300; ${rest}`),
    ])
    const stored = JSON.stringify(await dump())
    for (const secret of phone.cookies.values()) {
      expect(JSON.stringify([started.body, finished.body])).not.toContain(secret)
      expect(stored).not.toContain(secret)
    }
  })
})

describe("set-up is refused", () => {
  it.each(["", "TEST TEST TEST TESS", "TEST", "€".repeat(100)])(
    "with the code %o, and writes no row",
    async (wrong) => {
      await expectRefusal(
        () => phone.send(startSetUp, { code: wrong }),
        "This is not the set-up code.",
      )
    },
  )

  it("while the server has no proper code", async () => {
    const before = await dump()
    for (const SET_UP_CODE of ["", "short"]) {
      phone.change = () => makeContainer({ ...env, SET_UP_CODE })
      expect(await phone.send(startSetUp, { code: SET_UP_CODE })).toMatchObject({
        status: 503,
        body: { code: "unavailable" },
      })
    }
    expect(await dump()).toEqual(before)
  })

  it("once there is an owner, with the right code too", async () => {
    const late = await Phone.new()
    const { body } = await late.send(startSetUp, { code })
    await phone.setUp()
    const already = "This app is set up already."
    await expectRefusal(() => late.send(startSetUp, { code }), already)
    const input = {
      ...(await answerTo(body.challenge)),
      answer: await late.fingerprint.add(body.challenge),
    }
    await expectRefusal(() => late.send(finishSetUp, input), already)
  })

  it("to one of two people who finish at the same moment", async () => {
    const both = [phone, await Phone.new()]
    const answers = await Promise.all(both.map((one) => one.setUp()))
    // Both may have been let in together. Whoever was busy asks again, as the browser does.
    const again = await Promise.all(
      both.map(async (one, index) => {
        const first = answers[index]
        return first?.status === 200 ? first : one.setUp()
      }),
    )
    expect(again.map(({ status }) => status).sort()).toEqual([200, 422])
    const after = await dump()
    expect([after.owner, after.passkeys, after.devices].map((rows) => rows?.length)).toEqual([
      1, 1, 1,
    ])
  })

  it.each([
    ["without a checked fingerprint", { verified: false }],
    ["from another page", { origin: "https://elsewhere.test" }],
    ["for another host", { host: "elsewhere.test" }],
  ])("when the passkey answers %s", async (_, different) => {
    const { body } = await phone.send(startSetUp, { code })
    const input = await answerTo(body.challenge, different)
    await expectRefusal(
      () => phone.send(finishSetUp, input),
      "This passkey was not accepted. Try again.",
    )
  })

  it("without the grant that the code gave, and ten minutes after it", async () => {
    const { body } = await phone.send(startSetUp, { code })
    const input = await answerTo(body.challenge)
    const stranger = await Phone.new()
    await expectRefusal(() => stranger.send(finishSetUp, input), "Enter the set-up code again.")
    phone.now += 10 * minute
    await expectRefusal(() => phone.send(finishSetUp, input), "Enter the set-up code again.")
  })

  it("for a challenge that is five minutes old", async () => {
    const { body } = await phone.send(startSetUp, { code })
    phone.now += 5 * minute
    const input = await answerTo(body.challenge)
    await expectRefusal(() => phone.send(finishSetUp, input), "This took too long. Try again.")
    phone.now -= 1
    expect((await phone.send(finishSetUp, input)).status).toBe(200)
  })
})

describe("the steps about money", () => {
  const missing = async (on: Phone) => (await on.send(accessContracts.state, {})).body
  /** Up to the codes, which are saved. */
  const setUpOwner = async () => {
    await phone.setUp()
    await choosePin("739164")
    const { body } = await phone.send(accessContracts.state, {})
    expect(body).toEqual({ is: "unlocked", missing: "codes" })
    await phone.send(accessContracts.codesSaved, { version: 1 })
  }

  it("come after the codes, and another device goes on where they were left", async () => {
    await setUpOwner()
    expect(await missing(phone)).toEqual({ is: "unlocked", missing: "accounts" })
    const { types } = (await phone.send(moneyContracts.lists, {})).body
    const bank = types.find(({ name }) => name === "Bank account")
    if (bank === undefined) throw new Error("no type to start with")
    const saved = await phone.send(moneyContracts.saveAccount, {
      ...{ id: newId(), version: 0, name: "Main bank", colour: "blue", opening: 60_000_00 },
      ...{ typeId: bank.id, behaviour: bank.behaviour, details: { counts: true } },
    })
    expect(saved.status).toBe(200)
    const done = await phone.send(accessContracts.finishMoneyStep, { step: "accounts" })
    expect(done).toMatchObject({ status: 200, body: { changeId: null } })

    const laptop = await Phone.new(phone.fingerprint)
    await laptop.signIn()
    expect(await missing(laptop)).toEqual({ is: "unlocked", missing: "income" })
    await laptop.send(accessContracts.finishMoneyStep, { step: "income", cushion: 5_000_00 })
    expect(await missing(phone)).toEqual({ is: "unlocked", missing: "usual" })
  })

  it("are for the owner alone, with the app open", async () => {
    await setUpOwner()
    const stranger = await Phone.new()
    const { status } = await stranger.send(accessContracts.finishMoneyStep, { step: "accounts" })
    expect(status).toBe(401)
    await phone.send(accessContracts.lock, {})
    const locked = await phone.send(accessContracts.finishMoneyStep, { step: "accounts" })
    expect(locked.body).toMatchObject({ code: "locked" })
  })
})
