"use client"

import { type ReactNode, useRef, useState } from "react"
import { flushSync } from "react-dom"

interface ShowMoreProps<Item> {
  items: readonly Item[]
  first?: number
  children: (item: Item) => ReactNode
}

/** The start of a list. The rest opens in place, and the focus goes to the first that was added. */
export function ShowMore<Item extends { id: string }>({
  items,
  first = 3,
  children,
}: ShowMoreProps<Item>) {
  const [all, setAll] = useState(false)
  const list = useRef<HTMLUListElement>(null)

  return (
    <div className="divide-y divide-border">
      <ul ref={list} className="divide-y divide-border">
        {(all ? items : items.slice(0, first)).map((item) => (
          <li key={item.id} tabIndex={-1}>
            {children(item)}
          </li>
        ))}
      </ul>
      {items.length > first && (
        <button
          type="button"
          aria-expanded={all}
          className="press min-h-11.5 w-full text-center font-semibold"
          onClick={({ currentTarget }) => {
            flushSync(() => {
              setAll(!all)
            })
            if (all) currentTarget.scrollIntoView({ block: "nearest" })
            else list.current?.querySelectorAll<HTMLElement>(":scope > li")[first]?.focus()
          }}
        >
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  )
}
