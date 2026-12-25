import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type AddAnswer,
  type AddOptions,
  challengeIn,
  type Done,
  type Passkey,
  type PasskeyInList,
} from "../domain"
import { checkChallenge, makeChallenge } from "./challenges"
import { deviceOf } from "./device-of"
import { spendFresh } from "./fresh-check"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { newPasskey } from "./rows"

const madeFor = (deviceId: string) => ({ purpose: "add", deviceId }) as const

export const makeListPasskeys =
  (ports: { access: Pick<AccessReader, "passkeys"> }): UseCase<unknown, PasskeyInList[]> =>
  async () =>
    (await ports.access.passkeys()).map(({ id, name, lastUsedAt }) => ({ id, name, lastUsedAt }))

/** Names the passkeys there are, so that a device which has one makes no second one. */
export const makeStartAddPasskey =
  (ports: {
    access: Pick<AccessReader, "passkeys">
    passkeys: Pick<PasskeyChecker, "startAdd">
    secrets: Pick<Secrets, "hmac" | "random">
  }): UseCase<unknown, AddOptions> =>
  async (_input, context) => {
    const challenge = await makeChallenge(ports.secrets, madeFor(deviceOf(context)), context.now)
    return ports.passkeys.startAdd(challenge, await ports.access.passkeys())
  }

export const makeAddPasskey =
  (ports: {
    access: Pick<AccessReader, "passkey">
    passkeys: Pick<PasskeyChecker, "finishAdd">
    secrets: Secrets
    commit: Committer<{ passkeys: Passkey }>
  }): UseCase<{ answer: AddAnswer; name: string }, Done> =>
  async ({ answer, name }, context) => {
    const { access, passkeys, secrets, commit } = ports
    const wanted = madeFor(deviceOf(context))
    const { challenge, once } = await checkChallenge(
      secrets,
      challengeIn(answer),
      wanted,
      context.now,
    )
    const added = await passkeys.finishAdd(answer, challenge)
    if ((await access.passkey(added.credentialId)) !== null) {
      throw new AppError("rule", "This passkey is there already.")
    }
    await commit.commit(
      [{ op: "insert", table: "passkeys", row: newPasskey(added, name) }],
      { label: "New passkey", undo: false, once: [spendFresh(context), once] },
      context,
    )
    return { ok: true }
  }

/** One always remains. The guard of `commit` holds that for two devices at the same moment too. */
export const makeRemovePasskey =
  (ports: {
    access: Pick<AccessReader, "passkeys">
    commit: Committer<{ passkeys: Passkey }>
  }): UseCase<{ id: string }, Done> =>
  async ({ id }, context) => {
    const all = await ports.access.passkeys()
    const before = all.find((one) => one.id === id)
    if (before !== undefined && all.length === 1) {
      throw new AppError("rule", "This is your last passkey. Add another one first.")
    }
    if (before === undefined) return { ok: true }
    await ports.commit.commit(
      [{ op: "delete", table: "passkeys", before }],
      { label: "Passkey removed", undo: false, once: [spendFresh(context)] },
      context,
    )
    return { ok: true }
  }
