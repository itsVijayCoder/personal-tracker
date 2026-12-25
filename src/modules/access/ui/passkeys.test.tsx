import { afterEach, expect, it, vi } from "vitest"
import {
  addOptions,
  fakePasskeys,
  usedPasskey,
  useOptions,
} from "../../../../tests/helpers/passkey"
import { addAnswerInput, useAnswerInput } from "../domain"
import { askPasskey, isAskingForPasskey, makePasskey, PasskeyError } from "./passkeys"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const textOf = (bytes: BufferSource | undefined) => new TextDecoder().decode(bytes)

it("turns what the server wrote into bytes, and the answer into text that its contract takes", async () => {
  const { asked } = fakePasskeys()
  const used = await askPasskey(useOptions)
  expect(used).toEqual(usedPasskey)
  expect(useAnswerInput.parse(used)).toEqual(usedPasskey)
  const { publicKey } = asked[0] as CredentialRequestOptions
  expect(textOf(publicKey?.challenge)).toBe("a challenge")
  expect(textOf(publicKey?.allowCredentials?.[0]?.id)).toBe("ravi's passkey")
  expect(publicKey?.userVerification).toBe("required")

  const made = addAnswerInput.parse(await makePasskey(addOptions))
  expect(made.response.transports).toEqual(["internal"])
  const { publicKey: create } = asked[1] as CredentialCreationOptions
  expect(textOf(create?.user.id)).toBe("owner")
})

it.each([
  ["NotAllowedError", "cancelled"],
  ["AbortError", "replaced"],
  ["InvalidStateError", "exists"],
  ["SecurityError", "none"],
])("says what %s means", async (name, why) => {
  fakePasskeys().refuse(name)
  const failure = await askPasskey(useOptions).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(PasskeyError)
  expect(failure).toMatchObject({ why })
  expect(isAskingForPasskey()).toBe(false)
})

it("says so when the browser has no passkeys", async () => {
  vi.stubGlobal("PublicKeyCredential", undefined)
  await expect(askPasskey(useOptions)).rejects.toMatchObject({ why: "none" })
})
