"use client"

import { useEffect } from "react"

/**
 * Leads /Money to /money. Files are found by their exact name, and a phone likes to begin a typed
 * address with a capital letter. Shown on the page for unknown addresses, so it costs others nothing.
 */
export function LowerCaseAddress() {
  useEffect(() => {
    const { pathname, search, hash } = window.location
    const lower = pathname.toLowerCase()
    if (lower !== pathname) window.location.replace(lower + search + hash)
  }, [])
  return null
}
