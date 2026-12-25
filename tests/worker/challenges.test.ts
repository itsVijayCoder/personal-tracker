import { describe, expect, it } from "vitest"
import {
  type ChallengeFor,
  checkChallenge,
  makeChallenge,
} from "../../src/modules/access/application"
import { makeSecrets } from "../../src/platform/crypto"
import { fromBase64Url, toBase64Url } from "../../src/shared/bytes"

const now = 1_000_000_000
const minute = 60_000
const secrets = makeSecrets("00".repeat(32))
const unlock = { purpose: "unlock", deviceId: "phone" } as const
const outcome = (challenge: string | null, wanted: ChallengeFor = unlock, at = now) =>
  checkChallenge(secrets, challenge, wanted, at).then(
    () => "accepted",
    (error: unknown) => String(error),
  )
const refused = "Error: This took too long. Try again."

describe("a challenge", () => {
  it("works for five minutes, and is never the same", async () => {
    const challenge = await makeChallenge(secrets, unlock, now)
    expect(await outcome(challenge)).toBe("accepted")
    expect(await outcome(challenge, unlock, now + 5 * minute - 1)).toBe("accepted")
    expect(await outcome(challenge, unlock, now + 5 * minute)).toBe(refused)
    expect(await makeChallenge(secrets, unlock, now)).not.toBe(challenge)
  })

  it.each<ChallengeFor>([
    { purpose: "fresh", deviceId: "phone" },
    { purpose: "add", deviceId: "phone" },
    { purpose: "unlock", deviceId: "laptop" },
    { purpose: "unlock", deviceId: null },
  ])("made for something else, %o, does not unlock", async (made) => {
    const challenge = await makeChallenge(secrets, made, now)
    expect(await outcome(challenge, made)).toBe("accepted")
    expect(await outcome(challenge)).toBe(refused)
  })

  it("cannot be changed or made up", async () => {
    const challenge = await makeChallenge(secrets, unlock, now)
    const bytes = fromBase64Url(challenge)
    // One bit of the random part, of the time and of the signature.
    for (const place of [0, 39, 71]) {
      const changed = bytes.map((byte, index) => (index === place ? byte ^ 1 : byte))
      expect(await outcome(toBase64Url(changed))).toBe(refused)
    }
    const other = await makeChallenge(makeSecrets("01".repeat(32)), unlock, now)
    for (const madeUp of [other, null, "", "AAAA", challenge.slice(4), `${challenge}AAAA`]) {
      expect(await outcome(madeUp)).toBe(refused)
    }
  })
})
