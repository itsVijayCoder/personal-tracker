import {
  codeBytes,
  LIMITS,
  type NewCodes,
  type Owner,
  readCode,
  type RecoveryCode,
  writeCode,
} from "../domain"
import type { Secrets } from "./ports"
import { newRow } from "./rows"

type Hashes = Pick<Secrets, "hash" | "random">

/** What the database keeps of a code that somebody typed, or nothing if it cannot be one. */
export async function hashCode(secrets: Pick<Secrets, "hash">, typed: string) {
  const code = readCode(typed)
  return code === null ? null : secrets.hash(code)
}

/** Eight new codes, as they are shown once, and the rows that take the place of the old ones. */
export async function replaceCodes(secrets: Hashes, old: readonly RecoveryCode[]) {
  const codes = Array.from({ length: LIMITS.recoveryCodes }, () =>
    writeCode(secrets.random(codeBytes)),
  )
  const rows = await Promise.all(
    codes.map(async (code) => ({ ...newRow(), hash: await secrets.hash(readCode(code) ?? "") })),
  )
  return {
    codes,
    changes: [
      ...old.map((before) => ({ op: "delete", table: "recoveryCodes", before }) as const),
      ...rows.map((row) => ({ op: "insert", table: "recoveryCodes", row }) as const),
    ],
  }
}

/** The owner has new codes that nobody has saved yet. */
export const withNewCodes = (before: Owner) =>
  ({ op: "update", table: "owner", before, after: { ...before, codesSavedAt: null } }) as const

/** What the page gets. A commit raises the version of a row by one. */
export const shown = (codes: string[], before: Pick<Owner, "version">): NewCodes => ({
  codes,
  version: before.version + 1,
})
