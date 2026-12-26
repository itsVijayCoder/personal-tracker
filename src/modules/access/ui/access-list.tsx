"use client"

import type { Answer } from "@/client/use-answer"
import { now } from "@/client/clock"
import { Box } from "@/components/patterns/box"
import { ListRow } from "@/components/patterns/list-row"
import { TryAgain } from "@/components/patterns/try-again"
import { Button } from "@/components/ui/button"
import { lastUsed } from "./last-used"

interface Item {
  id: string
  name: string
  lastUsedAt: number | null
  current?: boolean
}

interface AccessListProps<T extends Item> {
  items: Answer<T[]>
  /** What the button of each row does. Without one there is only the list. */
  action?: { label: string; disabled: boolean; onPress: (item: T) => void }
}

/** Devices or passkeys, with their last use. */
export function AccessList<T extends Item>({ items, action }: AccessListProps<T>) {
  if (items.is === "loading") return <p role="status">Reading the list…</p>
  if (items.is === "failed") return <TryAgain why={items.why} onRetry={items.retry} />
  return (
    <Box>
      {items.data.map((item) => (
        <ListRow
          key={item.id}
          title={item.name}
          note={item.current === true ? "This device" : lastUsed(item.lastUsedAt, now())}
          value={
            action && (
              <Button
                variant="secondary"
                size="sm"
                className="px-3"
                disabled={action.disabled}
                aria-label={`${action.label} ${item.name}`}
                onClick={() => {
                  action.onPress(item)
                }}
              >
                {action.label}
              </Button>
            )
          }
        />
      ))}
    </Box>
  )
}
