import type { UseCase } from "@/shared/use-case"
import type { Done } from "../domain"
import { deviceOf } from "./device-of"
import type { AccessStore } from "./ports"

export const makeLock =
  ({ store }: { store: Pick<AccessStore, "lock"> }): UseCase<unknown, Done> =>
  async (_input, context) => {
    await store.lock(deviceOf(context))
    return { ok: true }
  }
