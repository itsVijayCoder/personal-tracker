import { create } from "zustand"

/** What the server said last about this device. The page follows it and decides nothing itself. */
export const useLock = create<{ state: "open" | "locked" | "signed_out" }>()(() => ({
  state: "open",
}))
