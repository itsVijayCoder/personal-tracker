import { eq } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, owner, passkeys, pins, recoveryCodes } from "@/platform/database/schema/access"
import type { AccessReader } from "../application"

export const makeAccessReader = (database: Database): AccessReader => ({
  owner: async () => (await database.select().from(owner).get()) ?? null,
  device: async (id) =>
    (await database.select().from(devices).where(eq(devices.id, id)).get()) ?? null,
  devices: () => database.select().from(devices),
  passkey: async (credentialId) =>
    (await database.select().from(passkeys).where(eq(passkeys.credentialId, credentialId)).get()) ??
    null,
  passkeys: () => database.select().from(passkeys),
  pin: async () => (await database.select().from(pins).get()) ?? null,
  recoveryCode: async (hash) =>
    (await database.select().from(recoveryCodes).where(eq(recoveryCodes.hash, hash)).get()) ?? null,
  recoveryCodes: () => database.select().from(recoveryCodes),
})
