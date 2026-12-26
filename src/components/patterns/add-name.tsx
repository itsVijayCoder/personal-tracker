"use client"

import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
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

interface AddInPlaceProps {
  /** What the field asks for. */
  field: string
  /** Whether it was taken. If not, the field stays with what was typed. */
  onAdd: (name: string) => boolean
  /** The button that the field takes the place of. */
  children: (start: () => void) => ReactNode
}

/** A button that turns into a field for one more name, and back once it is added. */
export function AddInPlace({ field, onAdd, children }: AddInPlaceProps) {
  const [typed, setTyped] = useState<string>()
  const place = useRef<HTMLDivElement>(null)
  const isTyping = typed !== undefined
  useEffect(() => {
    if (isTyping) place.current?.querySelector("input")?.focus()
  }, [isTyping])
  return (
    <div ref={place} className="contents">
      {typed === undefined ? (
        children(() => {
          setTyped("")
        })
      ) : (
        <AddName
          label={field}
          placeholder={field}
          typed={typed}
          onType={setTyped}
          onAdd={() => {
            if (!onAdd(typed)) return
            flushSync(() => {
              setTyped(undefined)
            })
            place.current?.querySelector("button")?.focus()
          }}
        />
      )}
    </div>
  )
}
