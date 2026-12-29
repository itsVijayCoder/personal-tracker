"use client"

import { cn } from "cn"
import { type ReactNode, useEffect, useRef } from "react"
import { AddInPlace } from "./add-name"
import { type Colour, colours } from "./colours"
import { Icon, type IconName } from "./icon"

interface AccountPickerProps {
  label: string
  accounts: readonly {
    id: string
    name: string
    icon: IconName
    colour: Colour
    /** What is in it, or owed on it. */
    note: ReactNode
  }[]
  value: string | null
  onPick: (id: string) => void
  onNew: () => void
  /** Where somebody can be chosen too. */
  people?: {
    all: readonly { id: string; name: string; note: ReactNode }[]
    /** Whether the name was taken. */
    onAdd: (name: string) => boolean
    /** It opens at them. */
    isFirst?: boolean
  }
}

const row = "group press flex min-h-12 w-full flex-wrap items-center gap-x-2.75 text-left"
const heading = "border-none pt-2 pb-0.5 text-xs font-semibold text-muted-foreground"
const mark = "edge grid size-8 shrink-0 place-items-center rounded-[11px]"
const name = "min-w-0 flex-[1_1_7rem] truncate font-medium group-aria-pressed:font-bold"

/**
 * The accounts to choose from, and one more button that makes a new one. Buttons and not radios: a
 * choice closes the list, so the arrow keys must not make one.
 */
export function AccountPicker({
  label,
  accounts,
  value,
  onPick,
  onNew,
  people,
}: AccountPickerProps) {
  const list = useRef<HTMLDivElement>(null)
  const startsAtPeople = people?.isFirst === true
  useEffect(() => {
    if (startsAtPeople) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [startsAtPeople])
  return (
    <div
      ref={list}
      role="group"
      aria-label={label}
      className="edge h-full scroll-py-1 divide-y divide-border overflow-y-auto overscroll-contain rounded-lg bg-secondary px-3 py-1 [scrollbar-width:none]"
    >
      {people && <p className={heading}>Your accounts</p>}
      {accounts.map(({ id, name: called, icon, colour, note }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => {
            onPick(id)
          }}
          className={row}
        >
          <span
            className={cn(
              mark,
              "text-on-account ring-foreground ring-offset-2 ring-offset-secondary group-aria-pressed:ring-2",
              colours[colour],
            )}
          >
            <Icon name={icon} className="size-4.5" />
          </span>
          <span className={name}>{called}</span>{" "}
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">{note}</span>
        </button>
      ))}
      {people && (
        <>
          <p className={heading}>People</p>
          {people.all.map(({ id, name: called, note }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === value}
              onClick={() => {
                onPick(id)
              }}
              className={row}
            >
              <span
                className={cn(
                  mark,
                  "bg-card ring-foreground ring-offset-2 ring-offset-secondary group-aria-pressed:ring-2",
                )}
              >
                <Icon name="person" className="size-4.5" />
              </span>
              <span className={name}>{called}</span>{" "}
              <span className="ml-auto text-sm text-muted-foreground tabular-nums">{note}</span>
            </button>
          ))}
          <AddInPlace field="Their name" onAdd={people.onAdd}>
            {(start) => (
              <button type="button" onClick={start} className={row}>
                <span className={`${mark} bg-card`}>
                  <Icon name="plus" className="size-4.5" />
                </span>
                <span className={name}>New person</span>
              </button>
            )}
          </AddInPlace>
        </>
      )}
      <button type="button" onClick={onNew} className={row}>
        <span className={`${mark} bg-card`}>
          <Icon name="plus" className="size-4.5" />
        </span>
        <span className={name}>New account or card</span>
      </button>
    </div>
  )
}
