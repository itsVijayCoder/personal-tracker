import { toBase64Url } from "@/shared/bytes"
import type { Secrets } from "./ports"

/** With a key that is not in the database: six digits alone could be tried out in seconds. */
export const hashPin = async (
  secrets: Pick<Secrets, "hmac">,
  { pin, salt }: { pin: string; salt: string },
): Promise<string> =>
  toBase64Url(await secrets.hmac("pin", new TextEncoder().encode(`${salt} ${pin}`)))
