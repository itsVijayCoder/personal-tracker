import { eq, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, owner, passkeys, pins, recoveryCodes } from "@/platform/database/schema/access"
import { settings } from "@/platform/database/schema/settings"
import { invariant } from "@/shared/invariant"
import type { AccessReader } from "../application"

/** The statements are made here and once, not again for each request. */
export function makeAccessReader(database: Database): AccessReader {
  const wanted = sql.placeholder("wanted")
  const door = database
    .select({ settings, owner, device: devices, pinId: pins.id })
    .from(settings)
    .leftJoin(owner, sql`true`)
    .leftJoin(pins, sql`true`)
    .leftJoin(devices, eq(devices.id, wanted))
    .prepare()
  const theOwner = database.select().from(owner).prepare()
  const device = database.select().from(devices).where(eq(devices.id, wanted)).prepare()
  const passkey = database
    .select()
    .from(passkeys)
    .where(eq(passkeys.credentialId, wanted))
    .prepare()
  const pin = database.select().from(pins).prepare()

  return {
    door: async (deviceId) => {
      const row = await door.get({ wanted: deviceId })
      invariant(row !== undefined, "a database without its first rows")
      const { pinId, ...rest } = row
      return { ...rest, hasPin: pinId !== null }
    },
    owner: async () => (await theOwner.get()) ?? null,
    device: async (id) => (await device.get({ wanted: id })) ?? null,
    devices: () => database.select().from(devices),
    passkey: async (credentialId) => (await passkey.get({ wanted: credentialId })) ?? null,
    passkeys: () => database.select().from(passkeys),
    pin: async () => (await pin.get()) ?? null,
    recoveryCode: async (hash) =>
      (await database.select().from(recoveryCodes).where(eq(recoveryCodes.hash, hash)).get()) ??
      null,
    recoveryCodes: () => database.select().from(recoveryCodes),
  }
}
