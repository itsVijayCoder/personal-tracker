import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { type ReactNode, useEffect, useState } from "react"

/** What follows the "?" in the address, as Next gives it to a page: also after `replaceState`. */
export function WithAddress({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState(() => window.location.search)
  useEffect(() => {
    // It takes the place of the one that every address has.
    window.history.replaceState = (...to) => {
      History.prototype.replaceState.apply(window.history, to)
      setSearch(window.location.search)
    }
    return () => {
      Reflect.deleteProperty(window.history, "replaceState")
    }
  }, [])
  return <SearchParamsContext value={new URLSearchParams(search)}>{children}</SearchParamsContext>
}
