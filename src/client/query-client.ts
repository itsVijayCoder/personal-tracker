import { QueryCache, QueryClient } from "@tanstack/react-query"
import { wasRefused } from "./api"
import { isWaiting, lockIfTold } from "./changes"

/** Reads again when somebody comes back to the app, and locks when the server says so. */
export function makeQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        lockIfTold(client, error)
      },
    }),
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < 2 && !wasRefused(error),
        // Without a connection it fails and says so, instead of waiting in silence.
        networkMode: "always",
        // What is read while a change is on its way may not know of it. All is read again after it.
        refetchOnWindowFocus: () => !isWaiting(client),
        refetchOnMount: () => !isWaiting(client),
      },
    },
  })
  return client
}
