"use client"

import { useEffect, useState } from "react"

/** What a value came to, once it has not changed for a moment, in milliseconds. */
export function useSettled<Value extends string | null>(value: Value, moment = 250): Value {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const later = setTimeout(() => {
      setSettled(value)
    }, moment)
    return () => {
      clearTimeout(later)
    }
  }, [value, moment])
  return settled
}
