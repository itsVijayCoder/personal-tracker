"use client"

import { useEffect, useRef, useState } from "react"
import { useNotice } from "@/client/stores/notice"
import type { Asker } from "@/client/use-change"

interface HeldProps<I> {
  mutate: (input: I, asker?: Asker) => void
  open: boolean
  onStored: () => void
}

/**
 * For a form that stays open until its change is stored: what was sent is kept until an answer says
 * what became of it. Closed in the meantime, a notice says it.
 */
export function useHeld<I>({ mutate, open, onStored }: HeldProps<I>) {
  const [sent, setSent] = useState<{ input: I; isLost: boolean } | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const isOpen = useRef(open)
  useEffect(() => {
    isOpen.current = open
    return () => {
      isOpen.current = false
    }
  }, [open])
  const send = (input: I) => {
    setSent({ input, isLost: false })
    setRefusal(null)
    mutate(input, {
      stored: (notice) => {
        useNotice.setState({ notice })
        if (isOpen.current) onStored()
      },
      refused: (why, { mayBeStored }) => {
        setSent(mayBeStored ? { input, isLost: true } : null)
        setRefusal(why)
        if (isOpen.current) return
        const onRetry = () => {
          mutate(input)
        }
        useNotice.setState({
          notice: { kind: "refused", message: why, onRetry: mayBeStored ? onRetry : null },
        })
      },
    })
  }
  return {
    isHeld: sent !== null,
    isLost: sent?.isLost === true,
    refusal,
    send,
    /** Nobody knows what became of it. The very same again is stored once. */
    sendAgain: () => {
      if (sent?.isLost === true) send(sent.input)
    },
    forget: () => {
      setRefusal(null)
    },
  }
}
