import * as z from "zod"
import { type LockAfter, lockAfterChoices } from "@/modules/access/domain"
import type { Definitions } from "./definition"

const labels: Record<LockAfter, string> = {
  0: "At once",
  1: "1 min",
  2: "2 min",
  5: "5 min",
}

/** On until somebody turns it off. */
const onAtFirst = {
  group: "privacy",
  schema: z.boolean(),
  initial: true,
  control: { kind: "switch" },
} as const

export const privacySettings: Pick<Definitions, "lockAfter" | "fingerprintFirst" | "cover"> = {
  lockAfter: {
    key: "lockAfter",
    group: "privacy",
    title: "Lock after",
    note: "How long you can be away",
    schema: z.literal(lockAfterChoices),
    initial: 1,
    control: {
      kind: "choice",
      options: lockAfterChoices.map((value) => ({ value, label: labels[value] })),
    },
  },
  fingerprintFirst: {
    ...onAtFirst,
    key: "fingerprintFirst",
    title: "Ask for fingerprint first",
    note: "MPIN stays available",
  },
  cover: { ...onAtFirst, key: "cover", title: "Cover the screen when switching apps" },
}
