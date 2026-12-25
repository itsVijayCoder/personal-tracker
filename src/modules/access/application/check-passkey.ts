import type { Context } from "@/shared/use-case"
import { challengeIn, passkeyRefused, type UseAnswer } from "../domain"
import { type ChallengeFor, checkChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"

export interface PasskeyPorts {
  access: Pick<AccessReader, "passkey">
  passkeys: Pick<PasskeyChecker, "finishUse">
  secrets: Secrets
}

/**
 * Checks that a passkey of the owner answered, on this device and for this purpose. Gives what must
 * be stored with whatever it allows: the used challenge and the new state of the passkey.
 */
export async function checkPasskey(
  { access, passkeys, secrets }: PasskeyPorts,
  answer: UseAnswer,
  purpose: ChallengeFor["purpose"],
  { deviceId, now }: Pick<Context, "deviceId" | "now">,
) {
  const wanted = { purpose, deviceId }
  const { challenge, once } = await checkChallenge(secrets, challengeIn(answer), wanted, now)
  const before = await access.passkey(answer.id)
  if (before === null) throw passkeyRefused()
  const { signCount } = await passkeys.finishUse(answer, challenge, before)
  const after = { ...before, signCount, lastUsedAt: now }
  return { once, change: { op: "update", table: "passkeys", before, after } as const }
}
