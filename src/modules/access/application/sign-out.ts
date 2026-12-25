import type { Committer } from "@/shared/commit"
import type { Context, UseCase } from "@/shared/use-case"
import type { Device, Done } from "../domain"
import { deviceOf } from "./device-of"
import type { AccessReader } from "./ports"
import type { WithTokens } from "./tokens"

interface Ports {
  access: Pick<AccessReader, "device">
  commit: Committer<{ devices: Device }>
}

/** Takes the session away, and its open grants with it. One that is gone already is fine. */
async function forget({ access, commit }: Ports, id: string, context: Context): Promise<Done> {
  const before = await access.device(id)
  await commit.commit(
    before === null ? [] : [{ op: "delete", table: "devices", before }],
    { label: "Sign-out", undo: false },
    context,
  )
  return { ok: true }
}

/** Forgets this device. It needs a passkey to come back. */
export const makeSignOut =
  (ports: Ports): UseCase<unknown, WithTokens<Done>> =>
  async (_input, context) => ({
    answer: await forget(ports, deviceOf(context), context),
    session: "end",
  })

/** Forgets another device, such as a phone that was lost. */
export const makeSignOutDevice =
  (ports: Ports): UseCase<{ id: string }, Done> =>
  ({ id }, context) =>
    forget(ports, id, context)
