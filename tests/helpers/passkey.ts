import { vi } from "vitest"
import { toBase64Url } from "../../src/shared/bytes"
import type { AddOptions, UseOptions } from "../../src/modules/access/domain"

const bytes = (text: string) => new TextEncoder().encode(text).buffer
const base64 = (text: string) => toBase64Url(new Uint8Array(bytes(text)))

export const useOptions: UseOptions = {
  challenge: base64("a challenge"),
  rpId: "app.test",
  timeout: 1000,
  allowCredentials: [
    { id: base64("ravi's passkey"), type: "public-key", transports: ["internal"] },
  ],
  userVerification: "required",
}
export const addOptions: AddOptions = {
  challenge: base64("a challenge"),
  rp: { id: "app.test", name: "Personal tracker" },
  user: { id: base64("owner"), name: "Owner", displayName: "Owner" },
  pubKeyCredParams: [{ alg: -7, type: "public-key" }],
  timeout: 1000,
  excludeCredentials: [],
  authenticatorSelection: {
    residentKey: "required",
    requireResidentKey: true,
    userVerification: "required",
  },
  attestation: "none",
}

const response = {
  clientDataJSON: bytes("client data"),
  authenticatorData: bytes("authenticator data"),
  signature: bytes("signature"),
  attestationObject: bytes("attestation"),
  getTransports: () => ["internal"],
}

/** What the passkey of these tests answers, as the server gets it. */
export const usedPasskey = {
  id: base64("ravi's passkey"),
  rawId: base64("ravi's passkey"),
  type: "public-key",
  response: {
    clientDataJSON: base64("client data"),
    authenticatorData: base64("authenticator data"),
    signature: base64("signature"),
  },
}

/** Stands in for the browser's window that asks for a finger. `refuse` is the name of its error. */
export function fakePasskeys() {
  const asked: (CredentialCreationOptions | CredentialRequestOptions)[] = []
  let refusal: string | undefined
  let hangs = false
  const answer = (options: (typeof asked)[number] = {}) => {
    asked.push(options)
    if (hangs) {
      hangs = false
      return new Promise<never>((_resolve, reject) => {
        options.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"))
        })
      })
    }
    if (refusal !== undefined) return Promise.reject(new DOMException("No", refusal))
    const credential = Object.create(PublicKeyCredential.prototype, {
      rawId: { value: bytes("ravi's passkey") },
      response: { value: response },
    }) as PublicKeyCredential
    return Promise.resolve(credential)
  }
  vi.spyOn(navigator.credentials, "get").mockImplementation(answer)
  vi.spyOn(navigator.credentials, "create").mockImplementation(answer)
  return {
    asked,
    /** The next request gets no answer, as in a browser that waits for a press it never sees. */
    hang: () => {
      hangs = true
    },
    refuse: (name: string | undefined) => {
      refusal = name
    },
  }
}
