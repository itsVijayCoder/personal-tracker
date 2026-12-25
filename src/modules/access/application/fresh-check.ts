import type { Committer, Once } from "@/shared/commit"
import { invariant } from "@/shared/invariant"
import type { Context, UseCase } from "@/shared/use-case"
import type { Done, Grant, Passkey, UseAnswer } from "../domain"
import { checkPasskey, type PasskeyPorts } from "./check-passkey"
import { deviceOf } from "./device-of"
import { newGrant } from "./rows"
import type { WithTokens } from "./tokens"

/** A passkey check on an open device allows one sensitive thing within five minutes. */
export const makeFinishFresh =
  (
    ports: PasskeyPorts & { commit: Committer<{ passkeys: Passkey; grants: Grant }> },
  ): UseCase<{ answer: UseAnswer }, WithTokens<Done>> =>
  async ({ answer }, context) => {
    const { once, change } = await checkPasskey(ports, answer, "fresh", context)
    const fresh = await newGrant(ports.secrets, "fresh", context.now, {
      deviceId: deviceOf(context),
    })
    await ports.commit.commit(
      [change, fresh.change],
      { label: "Fresh check", undo: false, once: [once] },
      context,
    )
    return { answer: { ok: true }, grant: fresh.grant }
  }

/** Spends the fresh check that let this request in. */
export function spendFresh({ grant }: Pick<Context, "grant">): Once {
  invariant(grant?.kind === "fresh", "a sensitive action without a fresh check")
  return { kind: "grant", key: grant.id }
}
