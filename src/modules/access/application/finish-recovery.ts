import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import {
  type AddAnswer,
  challengeIn,
  type Device,
  type Grant,
  type NewCodes,
  type Owner,
  type Passkey,
  type Pin,
  type RecoveryCode,
} from "../domain"
import { begin } from "./begin"
import { checkChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { shown, withNewCodes } from "./recovery-codes"
import type { WithTokens } from "./tokens"

/**
 * One commit makes the new passkey the only one, spends the code, signs out every device, forgets
 * the MPIN and gives eight new codes. Open grants go with the device or the code they rest on.
 */
export const makeFinishRecovery =
  (ports: {
    access: Pick<AccessReader, "owner" | "passkeys" | "pin" | "devices" | "recoveryCodes">
    passkeys: Pick<PasskeyChecker, "finishAdd">
    secrets: Secrets
    commit: Committer<{
      owner: Owner
      passkeys: Passkey
      devices: Device
      grants: Grant
      pins: Pin
      recoveryCodes: RecoveryCode
    }>
  }): UseCase<{ answer: AddAnswer; name: string }, WithTokens<NewCodes>> =>
  async ({ answer, name }, context) => {
    const { access, passkeys, secrets, commit } = ports
    const { now, deviceId, grant } = context
    if (grant?.kind !== "recovery" || grant.recoveryCodeId === null) {
      throw new AppError("rule", "Enter the recovery code again.")
    }
    const wanted = { purpose: "recovery", deviceId } as const
    const { challenge, once } = await checkChallenge(secrets, challengeIn(answer), wanted, now)
    const added = await passkeys.finishAdd(answer, challenge)

    const owner = await access.owner()
    invariant(owner !== null, "a recovery code without an owner")
    const pin = await access.pin()
    const oldCodes = await access.recoveryCodes()
    const { codes, changes, tokens } = await begin(secrets, { added, name, now, oldCodes })
    await commit.commit(
      [
        ...(await access.passkeys()).map(
          (before) => ({ op: "delete", table: "passkeys", before }) as const,
        ),
        ...(await access.devices()).map(
          (before) => ({ op: "delete", table: "devices", before }) as const,
        ),
        ...(pin === null ? [] : [{ op: "delete", table: "pins", before: pin } as const]),
        withNewCodes(owner),
        ...changes,
      ],
      {
        label: "Recovery",
        undo: false,
        once: [
          { kind: "recovery", key: grant.recoveryCodeId },
          { kind: "grant", key: grant.id },
          once,
        ],
      },
      context,
    )
    return { answer: shown(codes, owner), ...tokens }
  }
