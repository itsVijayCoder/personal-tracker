import { beforeEach, describe, expect, it } from "vitest"
import { makeAuthenticator } from "../../../../tests/worker/authenticator"
import { AppError } from "@/shared/errors"
import { makePasskeyChecker } from "."

const origin = "https://tracker.test"
const checker = makePasskeyChecker(origin)
const challenge = "bm90IGEgcmVhbCBjaGFsbGVuZ2U"
let phone: Awaited<ReturnType<typeof makeAuthenticator>>

beforeEach(async () => {
  phone = await makeAuthenticator(origin)
})

/** The refusal, after a look at everything it could give away. */
async function refusalOf(answer: Promise<unknown>) {
  const error: unknown = await answer.catch((thrown: unknown) => thrown)
  if (!(error instanceof AppError)) throw new Error("not refused, or not in our own words")
  expect(error.cause).toBeUndefined()
  expect(error.detail).toBeUndefined()
  return { code: error.code, message: error.message }
}
const refused = { code: "rule", message: "This passkey was not accepted. Try again." }

/** What a stranger, another site or a careless device would send. */
const wrong = [
  ["without a checked fingerprint", { verified: false }],
  ["from another page", { origin: "https://elsewhere.test" }],
  ["from the same host without encryption", { origin: "http://tracker.test" }],
  ["for another host", { host: "elsewhere.test" }],
  ["for a host above ours", { host: "test" }],
] as const

describe("adding a passkey", () => {
  it("asks for one that the browser can find by itself, with a checked person", () => {
    expect(checker.startAdd(challenge, [])).toMatchObject({
      challenge,
      rp: { id: "tracker.test" },
      attestation: "none",
      excludeCredentials: [],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    })
  })

  it("keeps what is needed to know it again", async () => {
    const added = await checker.finishAdd(await phone.add(challenge), challenge)
    expect(added).toEqual({
      credentialId: phone.credentialId,
      publicKey: expect.stringMatching(/^[\w-]+$/) as unknown,
      signCount: 0,
      transports: ["internal"],
    })
  })

  it.each(wrong)("refuses an answer %s", async (_, different) => {
    const answer = checker.finishAdd(await phone.add(challenge, different), challenge)
    expect(await refusalOf(answer)).toEqual(refused)
  })

  it("refuses an answer to another challenge, or to the question for using one", async () => {
    const other = checker.finishAdd(await phone.add("b3RoZXI"), challenge)
    expect(await refusalOf(other)).toEqual(refused)

    const { response } = await phone.use(challenge)
    const added = await phone.add(challenge)
    const mixed = {
      ...added,
      response: { ...added.response, clientDataJSON: response.clientDataJSON },
    }
    expect(await refusalOf(checker.finishAdd(mixed, challenge))).toEqual(refused)
  })

  it("refuses what is not an answer at all", async () => {
    const added = await phone.add(challenge)
    const broken = { ...added, response: { ...added.response, attestationObject: "AAAA" } }
    expect(await refusalOf(checker.finishAdd(broken, challenge))).toEqual(refused)
  })
})
