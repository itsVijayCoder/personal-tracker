import { isoCBOR } from "@simplewebauthn/server/helpers"
import type { AddAnswer, UseAnswer } from "../../src/modules/access/domain"
import { fromBase64Url, toBase64Url } from "../../src/shared/bytes"

/** What a test wants to be wrong about an answer. */
interface Different {
  /** The page that asked. */
  origin?: string
  /** The address that the passkey is for. */
  host?: string
  /** Whether the fingerprint was checked, or somebody only touched the device. */
  verified?: boolean
  signCount?: number
}

const text = (value: string) => new TextEncoder().encode(value)
const sha256 = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", data))

/** A number of an ASN.1 signature: no zeros in front, but one where it would look negative. */
function derInteger(bytes: Uint8Array): number[] {
  const first = bytes.findIndex((byte) => byte !== 0)
  const digits = [...bytes.slice(first)]
  const positive = (digits[0] ?? 0) < 128 ? digits : [0, ...digits]
  return [2, positive.length, ...positive]
}

export type Authenticator = Awaited<ReturnType<typeof makeAuthenticator>>

/** Stands in for the fingerprint reader of a phone, with one passkey that it makes when asked. */
export async function makeAuthenticator(page: string) {
  const algorithm = { name: "ECDSA", namedCurve: "P-256" }
  const keys = (await crypto.subtle.generateKey(algorithm, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair
  const credentialId = crypto.getRandomValues(new Uint8Array(32))
  const id = toBase64Url(credentialId)

  const clientData = (type: string, challenge: string, origin = page) =>
    text(JSON.stringify({ type, challenge, origin, crossOrigin: false }))

  async function authenticatorData(attested: number[], different: Different) {
    const { host = new URL(page).hostname, verified = true, signCount = 0 } = different
    const flags = 1 | (verified ? 4 : 0) | (attested.length > 0 ? 64 : 0)
    const count = [24, 16, 8, 0].map((shift) => (signCount >>> shift) & 255)
    return new Uint8Array([...(await sha256(text(host))), flags, ...count, ...attested])
  }

  return {
    credentialId: id,

    async add(challenge: string, different: Different = {}): Promise<AddAnswer> {
      const { x = "", y = "" } = (await crypto.subtle.exportKey(
        "jwk",
        keys.publicKey,
      )) as JsonWebKey
      const publicKey = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, fromBase64Url(x)],
          [-3, fromBase64Url(y)],
        ]),
      )
      const maker = new Array<number>(16).fill(0)
      const attested = [...maker, 0, credentialId.length, ...credentialId, ...publicKey]
      const attestation = isoCBOR.encode(
        new Map<string, unknown>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", await authenticatorData(attested, different)],
        ]) as Parameters<typeof isoCBOR.encode>[0],
      )
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: toBase64Url(clientData("webauthn.create", challenge, different.origin)),
          attestationObject: toBase64Url(attestation),
          transports: ["internal"],
        },
      }
    },

    async use(challenge: string, different: Different = {}): Promise<UseAnswer> {
      const data = await authenticatorData([], different)
      const client = clientData("webauthn.get", challenge, different.origin)
      const signed = new Uint8Array([...data, ...(await sha256(client))])
      const hashed = { name: "ECDSA", hash: "SHA-256" }
      const raw = new Uint8Array(await crypto.subtle.sign(hashed, keys.privateKey, signed))
      const numbers = [...derInteger(raw.slice(0, 32)), ...derInteger(raw.slice(32))]
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: toBase64Url(client),
          authenticatorData: toBase64Url(data),
          signature: toBase64Url(new Uint8Array([48, numbers.length, ...numbers])),
        },
      }
    },
  }
}
