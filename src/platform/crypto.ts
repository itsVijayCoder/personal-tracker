import { toBase64Url } from "@/shared/bytes"
import { invariant } from "@/shared/invariant"

const bytesOf = (text: string) => new TextEncoder().encode(text)

/** Everything that rests on randomness or on the key, which is a secret of the Worker. */
export function makeSecrets(key: string) {
  const readKey = () => {
    invariant(/^[0-9a-f]{64}$/i.test(key), "HMAC_KEY is not 64 hexadecimal digits")
    const bytes = Uint8Array.from({ length: 32 }, (_byte, index) =>
      Number.parseInt(key.slice(index * 2, index * 2 + 2), 16),
    )
    return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  }

  return {
    hmac: async (purpose: "pin" | "challenge", data: Uint8Array): Promise<Uint8Array> => {
      const signed = new Uint8Array([...bytesOf(`${purpose}\0`), ...data])
      return new Uint8Array(await crypto.subtle.sign("HMAC", await readKey(), signed))
    },
    hash: async (text: string): Promise<string> =>
      toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", bytesOf(text)))),
    random: (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length)),
    same: (one: string, other: string): boolean => {
      const [a, b] = [bytesOf(one), bytesOf(other)]
      return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b)
    },
  }
}
