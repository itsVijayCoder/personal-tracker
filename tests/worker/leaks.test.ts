import { env } from "cloudflare:workers"
import { beforeEach, expect, it, vi } from "vitest"
import type * as z from "zod"
import { accessContracts, type UseAnswer } from "../../src/modules/access/domain"
import type { Contract } from "../../src/shared/contract"
import { type Container, makeContainer } from "../../src/server/container"
import { choosePin, containerAt, forgetEverybody, Phone } from "./phone"

/* A cookie, token, code, MPIN, challenge or passkey answer is in no log, error or thrown value. */

const {
  addPasskey,
  codesSaved,
  devices,
  finishFresh,
  finishRecovery,
  finishSetUp,
  finishSignIn,
  finishUnlock,
  lock,
  newCodes,
  passkeys,
  removePasskey,
  setPin,
  signOut,
  signOutDevice,
  startAddPasskey,
  startFresh,
  startRecovery,
  startSetUp,
  startSignIn,
  startUnlock,
  state,
  touch,
  unlockWithPin,
} = accessContracts

/** Parts of a request that are no secret. */
const harmless = new Set([
  "Ravi's phone",
  "Another device",
  "Asia/Kolkata",
  "public-key",
  "internal",
])

const textsIn = (value: unknown): string[] => {
  if (typeof value === "string") return [value]
  if (typeof value !== "object" || value === null) return []
  return Object.values(value).flatMap(textsIn)
}

/** Everything about a thrown value that somebody could print, however deep. */
const printed = (error: unknown): string =>
  error instanceof Error
    ? [
        ...Object.getOwnPropertyNames(error).map((name) =>
          name === "cause" ? "" : JSON.stringify(Reflect.get(error, name)),
        ),
        printed(error.cause),
      ].join("\n")
    : JSON.stringify(error)

let secrets: Set<string>
let logs: string[]
let thrown: string[]
let refusals: string[]
let answers: string[]
let phone: Phone

/** The same container, but what its use cases throw is written down first. */
function overheard(use: Container): Container {
  const access = Object.fromEntries(
    Object.entries(use.access).map(([name, run]) => [
      name,
      async (...given: never[]) => {
        try {
          return await (run as (...all: never[]) => unknown)(...given)
        } catch (error) {
          thrown.push(printed(error))
          throw error
        }
      },
    ]),
  )
  return { ...use, access: access as unknown as Container["access"] }
}

/** Sends it, and remembers every secret that goes in or comes out. */
async function send<I extends z.ZodType, O>(contract: Contract<I, O>, input: z.input<I>) {
  const isSecret = (one: string) =>
    one.length >= 6 && !harmless.has(one) && one !== phone.fingerprint.credentialId
  for (const one of textsIn(input).filter(isSecret)) secrets.add(one)
  const { status, body } = await phone.send(contract, input)
  const { challenge, codes = [] } = body as { challenge?: string; codes?: string[] }
  if (challenge !== undefined) secrets.add(challenge)
  for (const code of codes) secrets.add(code)
  for (const token of phone.cookies.values()) secrets.add(token)
  ;(status === 200 ? answers : refusals).push(JSON.stringify(body))
  return { status, body }
}

const challengeOf = async (contract: typeof startSignIn | typeof startUnlock | typeof startFresh) =>
  (await send(contract, {})).body.challenge

function expectNoLeak() {
  // Otherwise this would pass by looking at nothing.
  expect(Math.min(secrets.size, logs.length, thrown.length, refusals.length)).toBeGreaterThan(5)
  const said = [...logs, ...thrown, ...refusals].join("\n")
  const leaked = [...secrets].filter((secret) => said.includes(secret))
  expect(leaked).toEqual([])
  const tokens = [...phone.cookies.values()]
  expect(tokens.filter((token) => answers.join("\n").includes(token))).toEqual([])
}

beforeEach(async () => {
  await forgetEverybody()
  secrets = new Set([env.SET_UP_CODE, env.HMAC_KEY])
  ;[logs, thrown, refusals, answers] = [[], [], [], []]
  for (const name of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    vi.spyOn(console, name).mockImplementation((...given: unknown[]) => {
      logs.push(given.map((one) => printed(one)).join(" "))
    })
  }
  phone = await Phone.new()
  phone.change = overheard
})

it("a whole life of a device, with every mistake on the way, tells no secret", async () => {
  await send(startSetUp, { code: "WRNG WRNG WRNG WRNG" })
  const { body } = await send(startSetUp, { code: env.SET_UP_CODE })
  const about = { name: "Ravi's phone", timeZone: "Asia/Kolkata" }
  const elsewhere = { origin: "https://elsewhere.test" }
  const add = (different = {}) => phone.fingerprint.add(body.challenge, different)
  await send(finishSetUp, { answer: await add(elsewhere), ...about })
  await send(finishSetUp, { answer: await add({ verified: false }), ...about })
  await send(finishSetUp, { answer: await add(), ...about })
  await send(finishSetUp, { answer: await add(), ...about })
  await choosePin("482915")
  await send(signOut, {})

  const signIn = (answer: UseAnswer) => send(finishSignIn, { answer, name: "Another device" })
  const unlock = (answer: UseAnswer) => send(finishUnlock, { answer })
  for (const [ask, finish] of [
    [startSignIn, signIn],
    [startUnlock, unlock],
  ] as const) {
    const challenge = await challengeOf(ask)
    for (const different of [elsewhere, { host: "elsewhere.test" }, { verified: false }, {}, {}]) {
      await finish(await phone.fingerprint.use(challenge, different))
    }
    const unknown = await phone.fingerprint.use("A".repeat(96))
    await finish(unknown)
    await finish({ ...unknown, response: { ...unknown.response, signature: "not base64url !" } })
  }

  await send(lock, {})
  await send(touch, { sinceTouch: 0 })
  await send(unlockWithPin, { pin: "48291x" })
  for (let count = 0; count < 6; count++) await send(unlockWithPin, { pin: "739164" })
  await send(unlockWithPin, { pin: "482915" })
  await send(state, {})
  await send(signOut, {})
  await send(state, {})
  expectNoLeak()
})

it("recovery and every sensitive action, with every mistake on the way, tell no secret", async () => {
  await phone.setUp()
  const elsewhere = { origin: "https://elsewhere.test" }
  const confirm = async () =>
    send(finishFresh, { answer: await phone.fingerprint.use(await challengeOf(startFresh)) })
  const missing = crypto.randomUUID()

  const unconfirmed = await phone.fingerprint.use(await challengeOf(startFresh), elsewhere)
  await send(finishFresh, { answer: unconfirmed })
  await confirm()
  for (const pin of ["111111", "739164", "739164"]) await send(setPin, { pin })
  await confirm()
  const { body } = await send(newCodes, {})
  await send(newCodes, {})
  await send(codesSaved, { version: body.version + 1 })
  await send(codesSaved, { version: body.version })

  const { challenge } = (await send(startAddPasskey, {})).body
  await confirm()
  for (const different of [elsewhere, {}]) {
    const answer = await phone.fingerprint.add(challenge, different)
    await send(addPasskey, { answer, name: "Another device" })
  }
  await send(removePasskey, { id: (await phone.send(passkeys, {})).body[0]?.id ?? "" })
  await send(devices, {})
  await send(signOutDevice, { id: missing })

  await send(startRecovery, { code: "WRNG WRNG WRNG WRNG" })
  const recovery = (await send(startRecovery, { code: body.codes[0] ?? "" })).body
  for (const different of [elsewhere, {}, {}]) {
    const answer = await phone.fingerprint.add(recovery.challenge, different)
    await send(finishRecovery, { answer, name: "Another device" })
  }
  expectNoLeak()
})

it("a database that fails tells no secret", async () => {
  await phone.setUp()
  await choosePin("482915")
  const fails = () => Promise.reject(new Error("D1_ERROR: disk I/O error: SQLITE_IOERR"))
  const statement = { bind: () => statement, all: fails, first: fails, raw: fails, run: fails }
  const broken = { prepare: () => statement, batch: fails, withSession: () => broken }
  const DB = broken as unknown as D1Database

  const unlock = await phone.fingerprint.use(await challengeOf(startUnlock))
  const owner = phone
  const stranger = await Phone.new(phone.fingerprint)
  phone = stranger
  const signIn = await phone.fingerprint.use(await challengeOf(startSignIn))
  // Lets the device in as usual. Everything after that fails.
  const failing = () => {
    const { checkAccess, clock } = containerAt(phone.now)
    return overheard({ ...makeContainer({ ...env, DB }), clock, checkAccess })
  }
  owner.change = failing
  stranger.change = failing
  await send(state, {})
  await send(startSetUp, { code: env.SET_UP_CODE })
  await send(finishSignIn, { answer: signIn, name: "Another device" })
  phone = owner
  await send(state, {})
  await send(startUnlock, {})
  await send(finishUnlock, { answer: unlock })
  await send(unlockWithPin, { pin: "482915" })
  await send(lock, {})
  await send(touch, { sinceTouch: 0 })
  await send(signOut, {})
  expect(answers).toHaveLength(2)
  // No try ended early: each one met the database.
  expect(refusals.filter((one) => !one.includes('"unexpected"'))).toEqual([])
  expectNoLeak()
})
