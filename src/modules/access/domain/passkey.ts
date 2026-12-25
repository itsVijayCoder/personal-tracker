import * as z from "zod"
import { fromBase64Url } from "@/shared/bytes"
import { AppError } from "@/shared/errors"

/** How a browser can reach a passkey. One it names that is not here is left out. */
const transports = ["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"] as const
export type Transport = (typeof transports)[number]

const bytes = (longest: number) => z.base64url().min(1).max(longest)
const credentialId = bytes(1400)
const credential = { id: credentialId, rawId: credentialId, type: z.literal("public-key") }

/** What a browser answers after it made a passkey. */
export const addAnswerInput = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: bytes(4000),
    attestationObject: bytes(12_000),
    transports: z
      .array(z.string())
      .default([])
      .transform((given) => transports.filter((one) => given.includes(one))),
  }),
})
export type AddAnswer = z.output<typeof addAnswerInput>

/** What a browser answers after a passkey was used. */
export const useAnswerInput = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: bytes(4000),
    authenticatorData: bytes(4000),
    signature: bytes(4000),
  }),
})
export type UseAnswer = z.output<typeof useAnswerInput>

interface Known {
  id: string
  type: "public-key"
  transports?: Transport[]
}

/** What a browser needs to make a passkey, as `PublicKeyCredentialCreationOptionsJSON` has it. */
export interface AddOptions {
  challenge: string
  rp: { id: string; name: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: { alg: number; type: "public-key" }[]
  timeout: number
  excludeCredentials: Known[]
  authenticatorSelection: {
    residentKey: "required"
    requireResidentKey: true
    userVerification: "required"
  }
  attestation: "none"
}

/** What a browser needs to use one, as `PublicKeyCredentialRequestOptionsJSON` has it. */
export interface UseOptions {
  challenge: string
  rpId: string
  timeout: number
  /** Empty lets the person choose from what the browser knows, and says nothing about anybody. */
  allowCredentials: Known[]
  userVerification: "required"
}

const clientData = z.object({ challenge: z.string() })

/** The challenge that an answer says it answers. Nobody has checked it yet. */
export function challengeIn({ response }: AddAnswer | UseAnswer): string | null {
  try {
    const text = new TextDecoder().decode(fromBase64Url(response.clientDataJSON))
    return clientData.parse(JSON.parse(text)).challenge
  } catch {
    return null
  }
}

/** The one answer to every passkey that is not accepted. It does not say why. */
export const passkeyRefused = () =>
  new AppError("rule", "This passkey was not accepted. Try again.")
