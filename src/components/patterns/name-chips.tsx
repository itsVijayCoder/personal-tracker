"use client"

import { useRef } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
  const add = () => {
    if (typed.trim() !== "") onAdd()
    field.current?.focus()
  }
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
      <span className="edge flex min-w-0 items-center rounded-md bg-secondary">
        <Input
          ref={field}
          autoComplete="off"
          placeholder={placeholder}
          value={typed}
          onValueChange={onType}
          onKeyDown={(event) => {
            // Enter adds this name, and saves the form only when nothing is typed here.
            if (event.key !== "Enter" || typed.trim() === "") return
            event.preventDefault()
            add()
          }}
          className="min-h-11 w-32 rounded-md bg-transparent py-0 pr-0 pl-3.75 text-lg"
        />
        <Button variant="ghost" size="pill" onClick={add}>
          Add
        </Button>
      </span>
    </div>
  )
}
