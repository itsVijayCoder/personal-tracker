"use client"

import { cva } from "class-variance-authority"
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react"

export interface GridKey<Key extends string> {
  key: Key
  /** What is drawn on it, if that is not the key itself. */
  face?: ReactNode
  label?: string
  /** Outlined on the keypad, without a ground on the sky. */
  quiet?: boolean
  /** Works also while the others do not. */
  always?: boolean
}

interface KeyGridProps<Key extends string> {
  /** `null` leaves a place empty. */
  keys: readonly (GridKey<Key> | null)[]
  look: "keypad" | "sky"
  onKey: (key: Key) => void
  /** What a key of the computer stands for, or nothing. */
  fromKeyboard: (key: string) => Key | undefined
  disabled?: boolean
}

const grid = cva("grid", {
  variants: {
    look: {
      keypad:
        "auto-rows-[minmax(46.5px,auto)] grid-cols-4 gap-1.5 short:auto-rows-[minmax(44px,auto)] short:gap-1.25",
      sky: "auto-rows-[minmax(62px,auto)] grid-cols-3 gap-x-3.5 gap-y-2.5",
    },
  },
})

const button = cva("press grid place-items-center font-display disabled:opacity-35", {
  variants: {
    look: {
      keypad: "rounded-[14px] text-[1.375rem] leading-none font-semibold [&_svg]:size-5.5",
      sky: "rounded-[22px] text-2xl leading-none font-medium [&_svg]:size-7",
    },
    quiet: { true: "", false: "edge" },
  },
  compoundVariants: [
    { look: "keypad", quiet: false, className: "bg-secondary" },
    { look: "keypad", quiet: true, className: "border-[1.5px] border-border font-sans" },
    { look: "sky", quiet: false, className: "bg-key-on-sky" },
  ],
})

/** Whoever types in a field, or in a sheet on top of the keys, does not mean the keys. */
const isMeant = ({ target, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
  !(ctrlKey || metaKey || altKey) &&
  !(target instanceof Element && target.closest("input, textarea, select, [contenteditable]"))

/** In the order they came. */
const shown = new Set<Element>()

/**
 * The one grid that hears the keyboard: the one that has the focus, or the newest that nothing
 * covers. So an MPIN never reaches the keys of a page behind the lock.
 */
function hearing(target: EventTarget | null) {
  const open = [...shown].filter((keys) => !keys.closest("[inert], [aria-hidden=true]"))
  return open.find((keys) => target instanceof Node && keys.contains(target)) ?? open.at(-1)
}

/** Large keys that answer when the finger comes down, and to the keyboard of a computer. */
export function KeyGrid<Key extends string>({
  keys,
  look,
  onKey,
  fromKeyboard,
  disabled = false,
}: KeyGridProps<Key>) {
  const place = useRef<HTMLDivElement>(null)
  const byFinger = useRef(false)

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const key = fromKeyboard(event.key)
    if (key === undefined || disabled || !isMeant(event)) return
    if (hearing(event.target) !== place.current) return
    event.preventDefault()
    // Only Delete goes on while it is held.
    if (!event.repeat || event.key === "Backspace") onKey(key)
  })
  useEffect(() => {
    const keys = place.current
    if (keys === null) return
    shown.add(keys)
    const listen = (event: KeyboardEvent) => {
      onKeyDown(event)
    }
    window.addEventListener("keydown", listen)
    return () => {
      shown.delete(keys)
      window.removeEventListener("keydown", listen)
    }
  }, [])

  return (
    <div ref={place} className={grid({ look })} data-base-ui-swipe-ignore>
      {keys.map((entry, index) =>
        entry === null ? (
          // Not the number alone: 9 is a key of its own.
          <span key={`empty ${index}`} />
        ) : (
          <button
            key={entry.key}
            type="button"
            disabled={disabled && entry.always !== true}
            aria-label={entry.label}
            className={button({ look, quiet: entry.quiet ?? false })}
            onMouseDown={(event) => {
              // The focus stays where it is, so that Enter does not press this key again. It only
              // leaves a field, whose keyboard would cover the keys.
              event.preventDefault()
              const { activeElement } = document
              if (activeElement instanceof HTMLInputElement) activeElement.blur()
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              byFinger.current = true
              onKey(entry.key)
            }}
            onClick={(event) => {
              // Enter, the space bar and screen readers click without a finger.
              if (event.detail === 0 || !byFinger.current) onKey(entry.key)
              byFinger.current = false
            }}
          >
            {entry.face ?? entry.key}
          </button>
        ),
      )}
    </div>
  )
}
