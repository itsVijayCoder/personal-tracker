import * as z from "zod"

export const id = z.uuid()

/** The caller names what it creates, so sending the same request twice cannot create it twice. */
export const newId = (): string => crypto.randomUUID()
