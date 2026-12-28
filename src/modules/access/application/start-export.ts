import type { Committer } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import type { Done, Grant } from "../domain"
import { deviceOf } from "./device-of"
import { spendFresh } from "./fresh-check"
import type { Secrets } from "./ports"
import { newGrant } from "./rows"
import type { WithTokens } from "./tokens"

/**
 * Turns a fresh check into the permission to read everything on this device for ten minutes. It is
 * not spent by reading, as a copy that has to start again must not ask for the finger again.
 */
export const makeStartExport =
  (ports: {
    secrets: Pick<Secrets, "hash" | "random">
    commit: Committer<{ grants: Grant }>
  }): UseCase<unknown, WithTokens<Done>> =>
  async (_input, context) => {
    const { change, grant } = await newGrant(ports.secrets, "export", context.now, {
      deviceId: deviceOf(context),
    })
    await ports.commit.commit(
      [change],
      { label: "Export", undo: false, once: [spendFresh(context)] },
      context,
    )
    return { answer: { ok: true }, grant }
  }
