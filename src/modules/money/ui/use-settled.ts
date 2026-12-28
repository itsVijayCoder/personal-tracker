"use client"

import { useEffect, useState } from "react"

/** What a value came to, once it has not changed for a moment. */
export function useSettled<Value extends string | null>(value: Value): Value {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const later = setTimeout(() => {
      setSettled(value)
    }, 250)
    return () => {
      clearTimeout(later)
    }
  }, [value])
  return settled
}
