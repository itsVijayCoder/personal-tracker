import type { AccessState } from "../domain"

/** What the server says about this device, or why it has said nothing. */
export type Access = AccessState | { is: "asking" } | { is: "unreachable"; why: string }

const signIn = "/sign-in"
const setUp = "/set-up"

/** The page that somebody may see now, or nothing while something else covers it. */
export function placeFor(access: Access, path: string): string | null {
  switch (access.is) {
    case "asking":
    case "unreachable":
    case "locked":
      return null
    case "signed_out":
      return access.setUpOpen ? setUp : signIn
    case "unlocked":
      if (access.missing !== null) return setUp
      return path === signIn || path === setUp ? "/" : path
  }
}
