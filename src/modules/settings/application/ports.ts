import type { ChangeRecord } from "@/shared/commit"

export interface ChangeReader {
  find: (id: string) => Promise<ChangeRecord | null>
}
