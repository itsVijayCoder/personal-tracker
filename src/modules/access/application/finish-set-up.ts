import type { SettingsReader } from "@/modules/settings/application"
import type { StoredSettings } from "@/modules/settings/domain"
import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type AddAnswer,
  challengeIn,
  type Device,
  type Done,
  type Owner,
  type Passkey,
} from "../domain"
import { checkChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { newDevice, newPasskey, newRow } from "./rows"
import { refuseSecondOwner } from "./start-set-up"
import { makeToken, type WithTokens } from "./tokens"

interface Ports {
  access: Pick<AccessReader, "hasOwner">
  settings: SettingsReader
  passkeys: Pick<PasskeyChecker, "finishAdd">
  secrets: Secrets
  commit: Committer<{ owner: Owner; passkeys: Passkey; devices: Device; settings: StoredSettings }>
}

interface Given {
  answer: AddAnswer
  /** What to call this device. */
  name: string
  /** Of this device. From now on a day is a day there. */
  timeZone: string
}

/** The first passkey makes its holder the owner, and signs this device in. */
export const makeFinishSetUp =
  (ports: Ports): UseCase<Given, WithTokens<Done>> =>
  async ({ answer, name, timeZone }, context) => {
    const { access, settings, passkeys, secrets, commit } = ports
    await refuseSecondOwner(access)
    const { now, deviceId, grant } = context
    if (grant?.kind !== "set-up") throw new AppError("rule", "Enter the set-up code again.")

    const wanted = { purpose: "set-up", deviceId } as const
    const { challenge, once } = await checkChallenge(secrets, challengeIn(answer), wanted, now)
    const added = await passkeys.finishAdd(answer, challenge)

    const { token, tokenHash } = await makeToken(secrets)
    const before = await settings.row()
    await commit.commit(
      [
        { op: "insert", table: "owner", row: { ...newRow(), id: "owner" } },
        { op: "insert", table: "passkeys", row: newPasskey(added, name) },
        { op: "insert", table: "devices", row: newDevice(tokenHash, name, now) },
        { op: "update", table: "settings", before, after: { ...before, timeZone } },
      ],
      {
        label: "Set-up",
        undo: false,
        once: [{ kind: "owner", key: "owner" }, { kind: "grant", key: grant.id }, once],
      },
      context,
    )
    return { answer: { ok: true }, session: { token } }
  }
