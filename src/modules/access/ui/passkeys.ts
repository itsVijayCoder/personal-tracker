import { ApiError } from "@/client/api"
import { fromBase64Url, toBase64Url } from "@/shared/bytes"
import type { AddAnswer, AddOptions, UseAnswer, UseOptions } from "../domain"

/** Why the browser gave no passkey. The message is for the person reading the screen. */
export class PasskeyError extends Error {
  constructor(
    /**
     * `cancelled` also when the time ran out, or when the browser wants a press first. `replaced`
     * when the page itself asked again.
     */
    readonly why: "cancelled" | "replaced" | "exists" | "none",
    message: string,
  ) {
    super(message)
  }
}

const reasons: Record<string, PasskeyError> = {
  NotAllowedError: new PasskeyError("cancelled", "That did not work. Try again."),
  AbortError: new PasskeyError("replaced", "The app asked again."),
  InvalidStateError: new PasskeyError("exists", "This device already has a passkey for the app."),
}
const impossible = new PasskeyError(
  "none",
  "This browser cannot use passkeys here. Open the app in Safari, Chrome, Edge or Firefox.",
)

/** What to tell somebody about something that went wrong at the door. */
export const reasonOf = (error: unknown): string =>
  error instanceof ApiError || error instanceof PasskeyError
    ? error.message
    : "Something went wrong. Try again."

let asking: AbortController | null = null
/** While the browser asks for a passkey its own window is in front. Nobody has left the app. */
export const isAskingForPasskey = (): boolean => asking !== null

/** A browser asks for one passkey at a time, so the newest request takes the place of the last. */
async function fromBrowser(
  ask: (signal: AbortSignal) => Promise<Credential | null>,
): Promise<PublicKeyCredential> {
  if (typeof PublicKeyCredential === "undefined") throw impossible
  asking?.abort()
  const mine = new AbortController()
  asking = mine
  try {
    const credential = await ask(mine.signal)
    if (credential instanceof PublicKeyCredential) return credential
  } catch (error) {
    throw (error instanceof DOMException && reasons[error.name]) || impossible
  } finally {
    if (asking === mine) asking = null
  }
  throw impossible
}

const text = (bytes: ArrayBuffer) => toBase64Url(new Uint8Array(bytes))
const known = (list: UseOptions["allowCredentials"]) =>
  // TypeScript's list of transports is older than the standard's.
  list.map(({ id, ...one }) => ({
    ...one,
    id: fromBase64Url(id),
  })) as PublicKeyCredentialDescriptor[]
const named = ({ rawId }: PublicKeyCredential) =>
  ({ id: text(rawId), rawId: text(rawId), type: "public-key" }) as const

/*
 * By hand, because `parseCreationOptionsFromJSON` and `toJSON` came to Safari only with 18.4.
 */

/** Makes a passkey on this device. The browser asks for the fingerprint or face. */
export async function makePasskey(options: AddOptions): Promise<AddAnswer> {
  const credential = await fromBrowser((signal) =>
    navigator.credentials.create({
      signal,
      publicKey: {
        ...options,
        challenge: fromBase64Url(options.challenge),
        user: { ...options.user, id: fromBase64Url(options.user.id) },
        excludeCredentials: known(options.excludeCredentials),
      },
    }),
  )
  const response = credential.response as AuthenticatorAttestationResponse
  return {
    ...named(credential),
    response: {
      clientDataJSON: text(response.clientDataJSON),
      attestationObject: text(response.attestationObject),
      // The contract leaves out the ones that it does not know.
      transports: response.getTransports() as AddAnswer["response"]["transports"],
    },
  }
}

/** Has somebody prove with a passkey that it is them. */
export async function askPasskey(options: UseOptions): Promise<UseAnswer> {
  const credential = await fromBrowser((signal) =>
    navigator.credentials.get({
      signal,
      publicKey: {
        ...options,
        challenge: fromBase64Url(options.challenge),
        allowCredentials: known(options.allowCredentials),
      },
    }),
  )
  const response = credential.response as AuthenticatorAssertionResponse
  return {
    ...named(credential),
    response: {
      clientDataJSON: text(response.clientDataJSON),
      authenticatorData: text(response.authenticatorData),
      signature: text(response.signature),
    },
  }
}
