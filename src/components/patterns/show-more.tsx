"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

interface ShowMoreProps<Item> {
  items: readonly Item[]
  first?: number
  /** How many there are, when not all of them are here. */
  total?: number
  /** Brings those that are not here yet. */
  older?: {
    label: string
    /** Why the last try failed. */
    why: string | null
    load: () => void
  }
  children: (item: Item) => ReactNode
}

const button = "press min-h-11.5 w-full text-center font-semibold"

const focusOn = (list: HTMLElement | null, at: number) => {
  list?.querySelectorAll<HTMLElement>(":scope > li")[at]?.focus()
}

/** The start of a list. The rest opens in place, and the focus goes to the first that was added. */
export function ShowMore<Item extends { id: string }>({
  items,
  first = 3,
  total,
  older,
  children,
}: ShowMoreProps<Item>) {
  const [all, setAll] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  /** Where older ones will start, while they are on their way. */
  const goesOnAt = useRef<number | null>(null)
  useEffect(() => {
    if (goesOnAt.current !== null) focusOn(list.current, goesOnAt.current)
    goesOnAt.current = null
  }, [items.length])
  const isOpen = all || items.length <= first
  const count = total ?? (older === undefined ? items.length : undefined)

  return (
    <div className="divide-y divide-border">
      <ul ref={list} className="divide-y divide-border">
        {(all ? items : items.slice(0, first)).map((item) => (
          <li key={item.id} tabIndex={-1}>
            {children(item)}
          </li>
        ))}
      </ul>
      {isOpen && older?.why != null && (
        <p role="alert" className="py-3">
          {older.why}
        </p>
      )}
      {isOpen && older !== undefined ? (
        <button
          type="button"
          className={button}
          onClick={() => {
            goesOnAt.current = items.length
            older.load()
          }}
        >
          {older.why === null ? older.label : "Try again"}
        </button>
      ) : (
        items.length > first && (
          <button
            type="button"
            aria-expanded={all}
            className={button}
            onClick={({ currentTarget }) => {
              flushSync(() => {
                setAll(!all)
              })
              if (all) currentTarget.scrollIntoView({ block: "nearest" })
              else focusOn(list.current, first)
            }}
          >
            {all ? "Show fewer" : count === undefined ? "Show more" : `Show all ${count}`}
          </button>
        )
      )}
    </div>
  )
}
