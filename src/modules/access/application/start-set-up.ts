import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { type AddOptions, type Grant, readCode } from "../domain"
import { makeChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { newGrant } from "./rows"
import type { WithTokens } from "./tokens"

/** Once there is an owner nobody else can become one, whatever code they have. */
export async function refuseSecondOwner(access: Pick<AccessReader, "owner">): Promise<void> {
  if ((await access.owner()) !== null) throw new AppError("rule", "This app is set up already.")
}

/** Checks the set-up code, and gives ten minutes to make the first passkey. */
export const makeStartSetUp =
  (ports: {
    access: Pick<AccessReader, "owner">
    passkeys: Pick<PasskeyChecker, "startAdd">
    secrets: Secrets
    commit: Committer<{ grants: Grant }>
    /** A secret of the Worker, chosen when it was deployed. */
    setUpCode: string
  }): UseCase<{ code: string }, WithTokens<AddOptions>> =>
  async ({ code }, context) => {
    const { access, passkeys, secrets, commit } = ports
    await refuseSecondOwner(access)

    const wanted = readCode(ports.setUpCode)
    if (wanted === null) {
      throw new AppError("unavailable", "The server has no set-up code yet.")
    }
    const isRight = secrets.same(
      await secrets.hash(readCode(code) ?? ""),
      await secrets.hash(wanted),
    )
    if (!isRight) throw new AppError("rule", "This is not the set-up code.")

    const { now, deviceId } = context
    const challenge = await makeChallenge(secrets, { purpose: "set-up", deviceId }, now)
    const { change, grant } = await newGrant(secrets, "set-up", now)
    await commit.commit([change], { label: "Set-up code", undo: false }, context)
    return { answer: passkeys.startAdd(challenge, []), grant }
  }
