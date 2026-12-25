import { sql } from "drizzle-orm"
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Grant, Passkey } from "@/modules/access/domain"
import { storedColumns } from "./columns"

/** One row, or none while the app belongs to nobody. */
export const owner = sqliteTable(
  "owner",
  { ...storedColumns, codesSavedAt: integer("codes_saved_at") },
  (table) => [check("owner_one_row", sql`${table.id} = 'owner'`)],
)

export const passkeys = sqliteTable("passkeys", {
  ...storedColumns,
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  signCount: integer("sign_count").notNull(),
  transports: text({ mode: "json" }).$type<Passkey["transports"]>().notNull(),
  name: text().notNull(),
  lastUsedAt: integer("last_used_at"),
})

/**
 * One row for each session. The single updates of `AccessStore` do not raise `version`, so a commit
 * that updates a device would overwrite them, a lock among them. Only an unlock may do that.
 */
export const devices = sqliteTable("devices", {
  ...storedColumns,
  tokenHash: text("token_hash").notNull().unique(),
  name: text().notNull(),
  expiresAt: integer("expires_at").notNull(),
  unlockedAt: integer("unlocked_at"),
  lastTouchAt: integer("last_touch_at").notNull(),
  lastReportAt: integer("last_report_at").notNull(),
  wrongPins: integer("wrong_pins").notNull().default(0),
})

/** One row, or none while no MPIN was chosen. */
export const pins = sqliteTable(
  "pins",
  { ...storedColumns, hash: text().notNull(), salt: text().notNull() },
  (table) => [check("pins_one_row", sql`${table.id} = 'pins'`)],
)

export const recoveryCodes = sqliteTable("recovery_codes", {
  ...storedColumns,
  hash: text().notNull().unique(),
})

/** Which of them were used is in `used_once`. They go with the device or the code they rest on. */
export const grants = sqliteTable(
  "grants",
  {
    ...storedColumns,
    tokenHash: text("token_hash").notNull().unique(),
    kind: text().$type<Grant["kind"]>().notNull(),
    deviceId: text("device_id").references(() => devices.id, { onDelete: "cascade" }),
    recoveryCodeId: text("recovery_code_id").references(() => recoveryCodes.id, {
      onDelete: "cascade",
    }),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    check("grants_kind", sql`${table.kind} IN ('set-up', 'recovery', 'fresh', 'export')`),
    check(
      "grants_device",
      sql`(${table.kind} IN ('fresh', 'export')) = (${table.deviceId} IS NOT NULL)`,
    ),
    check(
      "grants_recovery_code",
      sql`(${table.kind} = 'recovery') = (${table.recoveryCodeId} IS NOT NULL)`,
    ),
  ],
)
