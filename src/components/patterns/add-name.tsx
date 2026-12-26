"use client"

import { type Ref, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface AddNameProps {
  /** For whoever puts the focus here. */
  ref?: Ref<HTMLInputElement>
  typed: string
  onType: (typed: string) => void
  /** Only called when there is a name. */
  onAdd: () => void
  /** What the field is called, where no label stands beside it. */
  label?: string
  placeholder: string
}

/** One more name, typed where the others are. */
export function AddName({ ref, typed, onType, onAdd, label, placeholder }: AddNameProps) {
  const place = useRef<HTMLSpanElement>(null)
  const add = () => {
    place.current?.querySelector("input")?.focus()
    if (typed.trim() !== "") onAdd()
  }
  return (
    <span ref={place} className="edge flex min-w-0 shrink-0 items-center rounded-md bg-secondary">
      <Input
        ref={ref}
        autoComplete="off"
        aria-label={label}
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
  )
}
