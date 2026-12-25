import { ApiError, call } from "@/client/api"
import { accessContracts } from "../domain"
import { askPasskey } from "./passkeys"

/** Has somebody prove again that it is them. That is good for one sensitive action. */
export async function checkAgain(): Promise<void> {
  const answer = await askPasskey(await call(accessContracts.startFresh, {}))
  await call(accessContracts.finishFresh, { answer })
}

/** Does something sensitive, and asks for the passkey first only if the server wants it. */
export async function afterCheck<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "needs_fresh")) throw error
  }
  await checkAgain()
  return run()
}
