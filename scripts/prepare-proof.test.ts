import { mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readCode } from "@/modules/access/domain"
import { missingIn, writeSecrets } from "./prepare-proof.mjs"

const id = "0b5ff34e-3c1d-4b7c-9e7b-2f1d4f3c2a10"
const configWith = (origin: string, databaseId = id) => ({
  vars: { APP_ORIGIN: origin },
  d1_databases: [{ database_id: databaseId }],
})

describe("the two lines that only the owner knows", () => {
  it("accepts an address of the test Worker and the id of a database", () => {
    expect(missingIn(configWith("https://personal-tracker-proof.example.workers.dev"))).toEqual([])
  })

  it("says which of them still has its made-up value", () => {
    const [address, database] = missingIn(
      configWith("https://personal-tracker-proof.ACCOUNT.workers.dev", id.replace(/[^-]/g, "0")),
    )
    expect(address).toContain("APP_ORIGIN")
    expect(database).toContain("database_id")
  })

  it.each([
    ["a slash at the end", "https://personal-tracker-proof.example.workers.dev/"],
    ["the address of another Worker", "https://personal-tracker.example.workers.dev"],
    ["no https", "http://personal-tracker-proof.example.workers.dev"],
    ["nothing", ""],
  ])("refuses %s, with which no passkey would work", (_, origin) => {
    expect(missingIn(configWith(origin))).toHaveLength(1)
  })
})

describe("the secrets", () => {
  const newFile = () => join(mkdtempSync(join(tmpdir(), "tracker-proof-")), ".dev.vars.proof")

  it("are random, in the form that the app asks for, and for this user only", () => {
    const file = newFile()
    const code = writeSecrets(file)
    const [, key, written] =
      /^HMAC_KEY=([0-9a-f]{64})\nSET_UP_CODE=(.+)\n$/.exec(readFileSync(file, "utf8")) ?? []
    expect(written).toBe(code)
    expect(readCode(code)).toBe(code.replaceAll(" ", ""))
    expect(statSync(file).mode & 0o777).toBe(0o600)

    const other = newFile()
    expect(writeSecrets(other)).not.toBe(code)
    expect(readFileSync(other, "utf8")).not.toContain(key)
  })

  it("stay as they are when they are there already", () => {
    const file = newFile()
    const code = writeSecrets(file)
    const before = readFileSync(file, "utf8")
    expect(writeSecrets(file)).toBe(code)
    expect(readFileSync(file, "utf8")).toBe(before)
  })
})
