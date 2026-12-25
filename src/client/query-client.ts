import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query"
import { ApiError, mayWorkLater } from "./api"
import { forget, isWaiting } from "./previews"
import { useLock } from "./stores/lock"
import { useNotice } from "./stores/notice"

/** Reads again when somebody comes back to the app, and locks when the server says so. */
export function makeQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (!(error instanceof ApiError)) return
    if (error.code !== "locked" && error.code !== "signed_out") return
    forget(client)
    useNotice.setState({ notice: null })
    useLock.setState({ state: error.code })
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < 2 && mayWorkLater(error),
        // Without a connection it fails and says so, instead of waiting in silence.
        networkMode: "always",
        refetchOnWindowFocus: () => !isWaiting(client),
      },
      // What was sent is personal too, so it is not kept.
      mutations: { networkMode: "always", gcTime: 0 },
    },
  })
  return client
}
