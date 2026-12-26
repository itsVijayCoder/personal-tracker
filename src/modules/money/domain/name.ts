import * as z from "zod"

/** Drawn as nothing: joiners apart, which an emoji is made with, and the marks for its colour. */
const invisible = /[\u200b\u2060\ufeff\ufe0e\ufe0f]/g
const most = 40

/**
 * What tells one name from another. Two names that look the same to a person have the same key:
 * capitals, spaces at the ends and how a letter is stored make no difference. An emoji does.
 */
export const nameKey = (name: string): string =>
  name.normalize("NFKC").replace(invisible, "").trim().replace(/\s+/g, " ").toLowerCase()

/** As much of a longer text as a name can hold. */
export const shortName = (text: string): string => Array.from(text).slice(0, most).join("").trim()

/** What somebody called something, without stray spaces. */
export const nameInput = z
  .string()
  .transform((name) => name.normalize("NFC").trim().replace(/\s+/g, " "))
  .refine((name) => nameKey(name) !== "", "Give it a name.")
  .refine((name) => Array.from(name).length <= most, `Use ${String(most)} letters at most.`)
