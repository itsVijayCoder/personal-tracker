"use client"

import { type ReactNode, useEffect, useEffectEvent, useState } from "react"
import { flushSync } from "react-dom"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Box } from "./box"
import { Icon } from "./icon"
import { ListRow } from "./list-row"
import { SettingRow } from "./setting-row"

interface Named {
  id: string
  name: string
}

/** Part of a list with its own title. A row moves inside its group only. */
interface Group<Item> {
  title: string
  note: string
  holds: (item: Item) => boolean
}

interface ListEditorProps<Item> {
  items: readonly Item[]
  row: (item: Item) => {
    lead?: ReactNode
    note?: ReactNode
    value?: ReactNode
    tone?: "plain" | "off"
  }
  onAdd: () => void
  onEdit: (item: Item) => void
  /** Every id in its new order, once, when the owner is done. */
  onReorder: (ids: readonly string[]) => void
  /** Such as "New account". */
  addLabel: string
  /** What to do when there is nothing yet. */
  empty: string
  groups?: readonly Group<Item>[]
}

/** The rows in this order. One that it does not name has just arrived, and stands at the end. */
function sortBy<Item extends Named>(items: readonly Item[], ids: readonly string[]) {
  const place = new Map(ids.map((id, index) => [id, index]))
  const of = ({ id }: Item) => place.get(id) ?? ids.length
  return items.toSorted((one, other) => of(one) - of(other))
}

/** Any list that the owner defines: add, open, and put in order with buttons that a keyboard has too. */
export function ListEditor<Item extends Named>({
  items,
  row,
  onAdd,
  onEdit,
  onReorder,
  addLabel,
  empty,
  groups,
}: ListEditorProps<Item>) {
  /** Only while it is being put in order. */
  const [order, setOrder] = useState<readonly string[]>()
  const [said, setSaid] = useState("")
  const rows = order === undefined ? items : sortBy(items, order)

  const save = () => {
    if (rows.some(({ id }, index) => id !== items[index]?.id)) onReorder(rows.map(({ id }) => id))
  }
  const leave = useEffectEvent(save)
  useEffect(
    () => () => {
      leave()
    },
    [],
  )

  const drawn = (part: readonly Item[]) => (
    <Box>
      <ul className="divide-y divide-border">
        {part.map((item, index) => {
          const { value, ...about } = row(item)
          const to = (step: -1 | 1) => {
            const neighbour = part[index + step]
            if (neighbour === undefined) return undefined
            return () => {
              const ids = rows.map(({ id }) => id)
              const here = ids.indexOf(item.id)
              ids[ids.indexOf(neighbour.id)] = item.id
              ids[here] = neighbour.id
              setOrder(ids)
              setSaid(`${item.name}, ${index + step + 1} of ${part.length}`)
            }
          }
          return (
            <li key={item.id}>
              {order === undefined ? (
                <SettingRow
                  {...about}
                  title={item.name}
                  value={value}
                  onPress={() => {
                    onEdit(item)
                  }}
                />
              ) : (
                <ListRow
                  {...about}
                  title={item.name}
                  value={
                    <span className="-mr-3 flex">
                      <Move label={`Move ${item.name} up`} icon="up" onMove={to(-1)} />
                      <Move label={`Move ${item.name} down`} icon="down" onMove={to(1)} />
                    </span>
                  }
                />
              )}
            </li>
          )
        })}
      </ul>
    </Box>
  )

  return (
    <>
      <div
        className={cn(
          "mb-2.5 flex flex-wrap justify-between gap-2.5",
          // Done stays in reach while a row travels down a long list.
          order !== undefined && "sticky top-[calc(var(--safe-top)+0.5rem)] z-1",
        )}
      >
        {items.length > 1 && (
          <Button
            size="sm"
            variant={order === undefined ? "secondary" : "default"}
            onClick={() => {
              if (order === undefined) setOrder(items.map(({ id }) => id))
              else {
                save()
                setOrder(undefined)
              }
              setSaid("")
            }}
          >
            <Icon name={order === undefined ? "swap" : "check"} />
            {order === undefined ? "Reorder" : "Done"}
          </Button>
        )}
        <Button size="sm" variant="secondary" className="ml-auto" onClick={onAdd}>
          <Icon name="plus" />
          {addLabel}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      {rows.length === 0 ? (
        <Box>
          <p className="py-4 text-muted-foreground">{empty}</p>
        </Box>
      ) : groups === undefined ? (
        drawn(rows)
      ) : (
        groups.map(({ title, note, holds }) => {
          const part = rows.filter(holds)
          return (
            part.length > 0 && (
              <section key={title} className="mt-5.5">
                <h2 className="text-sm font-semibold">{title}</h2>
                <p className="mt-0.5 mb-2 text-sm text-muted-foreground">{note}</p>
                {drawn(part)}
              </section>
            )
          )
        })
      )}
    </>
  )
}

interface MoveProps {
  label: string
  icon: "up" | "down"
  /** Missing at the end of the list. */
  onMove: (() => void) | undefined
}

function Move({ label, icon, onMove }: MoveProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      disabled={onMove === undefined}
      onClick={({ currentTarget: button }) => {
        flushSync(() => onMove?.())
        // The row has moved on the page, which took the focus from it. At an end only the way back is left.
        const next = button.disabled
          ? button.parentElement?.querySelector("button:enabled")
          : button
        if (next instanceof HTMLElement) next.focus()
      }}
    >
      <Icon name={icon} />
    </Button>
  )
}
