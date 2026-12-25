import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import type { Done, NewCodes, Owner, RecoveryCode } from "../domain"
import { spendFresh } from "./fresh-check"
import type { AccessReader, Secrets } from "./ports"
import { replaceCodes, shown, withNewCodes } from "./recovery-codes"

async function theOwner(access: Pick<AccessReader, "owner">): Promise<Owner> {
  const owner = await access.owner()
  invariant(owner !== null, "an open device without an owner")
  return owner
}

/** Eight new recovery codes. The old ones stop working. */
export const makeNewCodes =
  (ports: {
    access: Pick<AccessReader, "owner" | "recoveryCodes">
    secrets: Pick<Secrets, "hash" | "random">
    commit: Committer<{ owner: Owner; recoveryCodes: RecoveryCode }>
  }): UseCase<unknown, NewCodes> =>
  async (_input, context) => {
    const owner = await theOwner(ports.access)
    const old = await ports.access.recoveryCodes()
    const { codes, changes } = await replaceCodes(ports.secrets, old)
    await ports.commit.commit(
      [withNewCodes(owner), ...changes],
      { label: "New recovery codes", undo: false, once: [spendFresh(context)] },
      context,
    )
    return shown(codes, owner)
  }

/** Until somebody says so, the app asks for it again: codes that nobody has seen help nobody. */
export const makeCodesSaved =
  (ports: {
    access: Pick<AccessReader, "owner">
    commit: Committer<{ owner: Owner }>
  }): UseCase<{ version: number }, Done> =>
  async ({ version }, context) => {
    const before = await theOwner(ports.access)
    if (before.version !== version) {
      throw new AppError("conflict", "These codes were replaced by newer ones.")
    }
    const after = { ...before, codesSavedAt: context.now }
    await ports.commit.commit(
      [{ op: "update", table: "owner", before, after }],
      { label: "Recovery codes saved", undo: false },
      context,
    )
    return { ok: true }
  }
