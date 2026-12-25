import type { Committer } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import type { Device, Done } from "../domain"
import { deviceOf } from "./device-of"
import type { AccessReader } from "./ports"
import type { WithTokens } from "./tokens"

/** Forgets this device. It needs a passkey to come back. */
export const makeSignOut =
  (ports: {
    access: Pick<AccessReader, "device">
    commit: Committer<{ devices: Device }>
  }): UseCase<unknown, WithTokens<Done>> =>
  async (_input, context) => {
    const before = await ports.access.device(deviceOf(context))
    await ports.commit.commit(
      before === null ? [] : [{ op: "delete", table: "devices", before }],
      { label: "Sign-out", undo: false },
      context,
    )
    return { answer: { ok: true }, session: "end" }
  }
