/**
 * Gets this computer ready for docs/runbooks/first-test-on-cloudflare.md. It talks to nobody: the
 * commands that create or deploy something are the owner's to run.
 */
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { unstable_readConfig } from "wrangler"

/** `wrangler dev --env proof` reads this name by itself, and Git ignores it. */
const secretsFile = ".dev.vars.proof"
const testAddress = /^https:\/\/personal-tracker-proof\.[a-z\d-]+\.workers\.dev$/

/**
 * What still has to be filled in under `env.proof`.
 * @param {{ vars: Record<string, unknown>, d1_databases: { database_id?: string | undefined }[] }} config
 */
export function missingIn({ vars, d1_databases: [database] }) {
  const missing = []
  if (!testAddress.test(String(vars.APP_ORIGIN))) {
    missing.push(
      "APP_ORIGIN is not yet https://personal-tracker-proof.<your account name>.workers.dev, without a slash at the end.",
    )
  }
  if (!/[1-9a-f]/.test(database?.database_id ?? "")) {
    missing.push("database_id is not yet the id that 'wrangler d1 create' showed.")
  }
  return missing
}

/** The characters of src/modules/access/domain/code.ts, which a test compares. */
const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
const newCode = () =>
  Array.from(randomBytes(16), (byte) => letters[byte % letters.length])
    .join("")
    .replace(/.{4}(?=.)/g, "$& ")

/**
 * Writes new secrets, unless there are some already: another code would not fit a Worker that is
 * deployed.
 * @param {string} file
 * @returns {string} the set-up code
 */
export function writeSecrets(file) {
  if (!existsSync(file)) {
    const key = randomBytes(32).toString("hex")
    writeFileSync(file, `HMAC_KEY=${key}\nSET_UP_CODE=${newCode()}\n`, { mode: 0o600 })
  }
  const code = /^SET_UP_CODE=(.+)$/m.exec(readFileSync(file, "utf8"))?.[1]
  if (code === undefined) throw new Error(`${file} holds no SET_UP_CODE.`)
  return code
}

if (import.meta.main) {
  const missing = missingIn(unstable_readConfig({ config: "wrangler.jsonc", env: "proof" }))
  if (missing.length > 0) {
    console.error(["In wrangler.jsonc, under env.proof:", ...missing].join("\n  "))
    process.exitCode = 1
  } else {
    console.log(`Your set-up code, from ${secretsFile}:\n\n  ${writeSecrets(secretsFile)}\n`)
  }
}
