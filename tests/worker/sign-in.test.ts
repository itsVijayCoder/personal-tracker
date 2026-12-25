import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { accessContracts } from "../../src/modules/access/domain"
import { settingsContracts } from "../../src/modules/settings/domain"
import { dump } from "./dump"
import { expectRefusal } from "./expect-refusal"
import { forgetEverybody, Phone, start } from "./phone"

const { startSignIn, finishSignIn, startSetUp, state } = accessContracts
const minute = 60_000
const day = 24 * 60 * minute
const tooLate = "This took too long. Try again."
const notAccepted = "This passkey was not accepted. Try again."

/** Ravi's phone, where the app was set up, and his laptop, which has the same passkey. */
let phone: Phone
let laptop: Phone

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  await forgetEverybody()
  phone = await Phone.new()
  await phone.setUp()
  laptop = await Phone.new(phone.fingerprint)
})

const inputFor = async (challenge: string, different = {}) => ({
  answer: await laptop.fingerprint.use(challenge, different),
  name: "Ravi's laptop",
})
const challengeFor = async (one: Phone) => (await one.send(startSignIn, {})).body.challenge

describe("signing in", () => {
  it("adds a device, opens it, and leaves the others as they are", async () => {
    expect((await laptop.signIn()).status).toBe(200)
    for (const one of [phone, laptop]) {
      expect((await one.send(settingsContracts.get, {})).status).toBe(200)
    }
    const { devices, passkeys } = await dump()
    expect(devices).toHaveLength(2)
    expect(passkeys).toMatchObject([{ last_used_at: start }])
  })

  it("says nothing about the passkeys there are", async () => {
    expect((await laptop.send(startSignIn, {})).body).toMatchObject({
      allowCredentials: [],
      userVerification: "required",
      rpId: "localhost",
    })
  })

  it("lasts 90 days", async () => {
    phone.now = start + 90 * day - 1
    expect((await phone.send(settingsContracts.get, {})).status).toBe(423)
    phone.now += 1
    expect((await phone.send(settingsContracts.get, {})).status).toBe(401)
    expect((await phone.send(state, {})).body).toEqual({ is: "signed_out", setUpOpen: false })
  })

  it("is not for a device that is signed in already", async () => {
    await expectRefusal(() => phone.send(startSignIn, {}), "This device is signed in already.")
  })
})

describe("a challenge", () => {
  it("works once", async () => {
    const input = await inputFor(await challengeFor(laptop))
    expect((await laptop.send(finishSignIn, input)).status).toBe(200)
    const stranger = await Phone.new()
    await expectRefusal(
      () => stranger.send(finishSignIn, input),
      "This works once, and it was used before.",
      409,
    )
  })

  it("works once at the same moment", async () => {
    const input = await inputFor(await challengeFor(laptop))
    const others = [laptop, await Phone.new()]
    const answers = await Promise.all(others.map((one) => one.send(finishSignIn, input)))
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    expect((await dump()).devices).toHaveLength(2)
  })

  it("is refused when it is five minutes old", async () => {
    const input = await inputFor(await challengeFor(laptop))
    laptop.now += 5 * minute
    await expectRefusal(() => laptop.send(finishSignIn, input), tooLate)
    laptop.now -= 1
    expect((await laptop.send(finishSignIn, input)).status).toBe(200)
  })

  it("is refused when it was made for adding a passkey", async () => {
    await forgetEverybody()
    const { body } = await laptop.send(startSetUp, { code: env.SET_UP_CODE })
    const input = await inputFor(body.challenge)
    await expectRefusal(() => laptop.send(finishSignIn, input), tooLate)
  })

  it("is refused on another device than it was made for", async () => {
    const input = await inputFor(await challengeFor(laptop))
    await expectRefusal(() => phone.send(finishSignIn, input), tooLate)
  })
})

describe("a passkey", () => {
  it.each([
    ["without a checked fingerprint", { verified: false }],
    ["from another page", { origin: "https://elsewhere.test" }],
    ["for another host", { host: "elsewhere.test" }],
  ])("is refused %s", async (_, different) => {
    const input = await inputFor(await challengeFor(laptop), different)
    await expectRefusal(() => laptop.send(finishSignIn, input), notAccepted)
  })

  it("is refused when nobody knows it, or when it signed something else", async () => {
    const challenge = await challengeFor(laptop)
    const stranger = await Phone.new()
    const theirs = { answer: await stranger.fingerprint.use(challenge), name: "Meena's phone" }
    await expectRefusal(() => laptop.send(finishSignIn, theirs), notAccepted)

    // Their signature under the name of Ravi's passkey.
    const { credentialId } = phone.fingerprint
    const mixed = { ...theirs, answer: { ...theirs.answer, id: credentialId, rawId: credentialId } }
    await expectRefusal(() => laptop.send(finishSignIn, mixed), notAccepted)
  })

  it("is refused when its counter does not go up", async () => {
    expect((await laptop.signIn({ signCount: 5 })).status).toBe(200)
    expect((await dump()).passkeys).toMatchObject([{ sign_count: 5 }])
    for (const signCount of [5, 4, 0]) {
      const other = await Phone.new(phone.fingerprint)
      const input = await inputFor(await challengeFor(other), { signCount })
      await expectRefusal(() => other.send(finishSignIn, input), notAccepted)
    }
    const other = await Phone.new(phone.fingerprint)
    expect((await other.signIn({ signCount: 6 })).status).toBe(200)
  })

  it("may stay at zero, as those do that do not count", async () => {
    for (const one of [laptop, await Phone.new(phone.fingerprint)]) {
      expect((await one.signIn({ signCount: 0 })).status).toBe(200)
    }
  })
})

describe("what the page may know", () => {
  it("is whether set-up is open, while nobody is signed in", async () => {
    expect((await laptop.send(state, {})).body).toEqual({ is: "signed_out", setUpOpen: false })
    await forgetEverybody()
    expect((await laptop.send(state, {})).body).toEqual({ is: "signed_out", setUpOpen: true })
  })

  it("is whether this device is locked", async () => {
    expect((await phone.send(state, {})).body).toMatchObject({ is: "unlocked" })
    phone.now += minute
    expect((await phone.send(state, {})).body).toMatchObject({ is: "locked" })
  })
})
