import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server"
import { fromBase64Url, toBase64Url } from "@/shared/bytes"
import { invariant } from "@/shared/invariant"
import type { PasskeyChecker } from "../application"
import { LIMITS, minutes, type Passkey, passkeyRefused } from "../domain"

/** ES256, EdDSA and RS256, which between them every phone and computer has. */
const algorithms = [-7, -8, -257]

const timeout = minutes(LIMITS.challengeMinutes)

const knownTo = (known: readonly Passkey[]) =>
  known.map(({ credentialId, transports }) => ({
    id: credentialId,
    type: "public-key" as const,
    transports: [...transports],
  }))

/**
 * The library names the challenge and the address in its errors. So its errors end here, without a
 * trace of them in ours.
 */
async function orRefuse<Checked extends { verified: boolean }>(checking: Promise<Checked>) {
  const checked = await checking.catch(() => null)
  if (checked?.verified !== true) throw passkeyRefused()
  return checked
}

/** For the app at this address. A passkey belongs to its full host name and to nothing above it. */
export function makePasskeyChecker(origin: string): PasskeyChecker {
  const host = new URL(origin).hostname
  const expected = {
    expectedOrigin: origin,
    expectedRPID: host,
    requireUserVerification: true,
  }

  return {
    startAdd: (challenge, known) => ({
      challenge,
      rp: { id: host, name: "Personal tracker" },
      // One person, so the name is a word. The same id lets a new passkey replace a dead one.
      user: {
        id: toBase64Url(new TextEncoder().encode("owner")),
        name: "Owner",
        displayName: "Owner",
      },
      pubKeyCredParams: algorithms.map((alg) => ({ alg, type: "public-key" })),
      timeout,
      excludeCredentials: knownTo(known),
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      attestation: "none",
    }),

    async finishAdd(answer, challenge) {
      const { registrationInfo } = await orRefuse(
        verifyRegistrationResponse({
          ...expected,
          response: { ...answer, clientExtensionResults: {} },
          expectedChallenge: challenge,
          supportedAlgorithmIDs: algorithms,
        }),
      )
      invariant(registrationInfo !== undefined, "a checked passkey without its key")
      const { id, publicKey, counter } = registrationInfo.credential
      return {
        credentialId: id,
        publicKey: toBase64Url(publicKey),
        signCount: counter,
        transports: answer.response.transports,
      }
    },

    startUse: (challenge, known) => ({
      challenge,
      rpId: host,
      timeout,
      allowCredentials: knownTo(known),
      userVerification: "required",
    }),

    // The library refuses a counter that does not go up, unless it stays at zero.
    async finishUse(answer, challenge, { credentialId, publicKey, signCount, transports }) {
      const { authenticationInfo } = await orRefuse(
        verifyAuthenticationResponse({
          ...expected,
          response: { ...answer, clientExtensionResults: {} },
          expectedChallenge: challenge,
          credential: {
            id: credentialId,
            publicKey: fromBase64Url(publicKey),
            counter: signCount,
            transports: [...transports],
          },
        }),
      )
      return { signCount: authenticationInfo.newCounter }
    },
  }
}
