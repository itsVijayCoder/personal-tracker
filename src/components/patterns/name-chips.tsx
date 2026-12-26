"use client"

import { useRef } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { AddName } from "./add-name"
import { Icon } from "./icon"

interface NameChipsProps {
  names: readonly { id: string; name: string }[]
  onRemove: (id: string) => void
  /** What stands in the field for one more. It is not among the names yet. */
  typed: string
  onType: (typed: string) => void
  onAdd: () => void
  placeholder: string
}

/** A few names that belong to something: each can be taken away, and one more can be typed. */
export function NameChips({ names, onRemove, typed, onType, onAdd, placeholder }: NameChipsProps) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-wrap gap-2">
      {names.length > 0 && (
        <ul className="contents">
          {names.map(({ id, name }) => (
            <li key={id} className="flex">
              <Button
                variant="secondary"
                size="pill"
                aria-label={`Remove ${name}`}
                onClick={({ currentTarget }) => {
                  const next = currentTarget.closest("li")?.nextElementSibling
                  flushSync(() => {
                    onRemove(id)
                  })
                  ;(next?.querySelector("button") ?? field.current)?.focus()
                }}
              >
                <span className="wrap-anywhere">{name}</span>
                <Icon name="close" className="size-3.5 opacity-70" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AddName ref={field} typed={typed} onType={onType} onAdd={onAdd} placeholder={placeholder} />
    </div>
  )
}
