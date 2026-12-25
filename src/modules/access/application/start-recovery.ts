import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { AddOptions, Grant } from "../domain"
import { makeChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { hashCode } from "./recovery-codes"
import { newGrant } from "./rows"
import type { WithTokens } from "./tokens"

/**
 * Checks a recovery code, and gives ten minutes to make one new passkey. The code is spent only when
 * that passkey is there, so giving up halfway loses nothing.
 */
export const makeStartRecovery =
  (ports: {
    access: Pick<AccessReader, "recoveryCode">
    passkeys: Pick<PasskeyChecker, "startAdd">
    secrets: Secrets
    commit: Committer<{ grants: Grant }>
  }): UseCase<{ code: string }, WithTokens<AddOptions>> =>
  async ({ code }, context) => {
    const { access, passkeys, secrets, commit } = ports
    const hash = await hashCode(secrets, code)
    const known = hash === null ? null : await access.recoveryCode(hash)
    if (known === null) throw new AppError("rule", "This is not one of your recovery codes.")

    const { now, deviceId } = context
    const challenge = await makeChallenge(secrets, { purpose: "recovery", deviceId }, now)
    const { change, grant } = await newGrant(secrets, "recovery", now, { recoveryCodeId: known.id })
    await commit.commit([change], { label: "Recovery code", undo: false }, context)
    // The old passkeys go, so the browser may make a new one where one of them still is.
    return { answer: passkeys.startAdd(challenge, []), grant }
  }
