import { eq } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, owner, passkeys } from "@/platform/database/schema/access"
import type { AccessReader } from "../application"

export const makeAccessReader = (database: Database): AccessReader => ({
  hasOwner: async () => (await database.select({ id: owner.id }).from(owner)).length > 0,
  device: async (id) =>
    (await database.select().from(devices).where(eq(devices.id, id)).get()) ?? null,
  passkey: async (credentialId) =>
    (await database.select().from(passkeys).where(eq(passkeys.credentialId, credentialId)).get()) ??
    null,
})
