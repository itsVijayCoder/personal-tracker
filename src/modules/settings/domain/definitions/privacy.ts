import * as z from "zod"
import { type LockAfter, lockAfterChoices } from "@/modules/access/domain"
import type { Definitions } from "./definition"

const labels: Record<LockAfter, string> = {
  0: "At once",
  1: "1 minute",
  2: "2 minutes",
  5: "5 minutes",
}

export const privacySettings: Pick<Definitions, "lockAfter"> = {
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
}
