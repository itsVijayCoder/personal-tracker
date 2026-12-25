import { cn } from "cn"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Icon } from "./icon"
import { isAt, type Places } from "./places"

interface SideNavProps {
  places: Places
  path: string | null
  onAdd: () => void
  onLock: () => void
}

// Drawn 42 high, answers to 44.
const row =
  "relative flex min-h-10.5 shrink-0 items-center gap-2.75 rounded-sm px-2.75 font-medium after:absolute after:inset-x-0 after:-inset-y-px hover:bg-border aria-[current=page]:edge aria-[current=page]:bg-secondary"

/** Every place at the side of a desktop, with Add on top. */
export function SideNav({ places: { bar, more }, path, onAdd, onLock }: SideNavProps) {
  return (
    <div className="flex h-full flex-col gap-0.75">
      <Button onClick={onAdd} className="mb-3">
        <Icon name="plus" />
        Add
      </Button>
      {[...bar, ...more].map((place) => (
        <Link
          key={place.href}
          href={place.href}
          {...(isAt(place, path) && { "aria-current": "page" })}
          className={cn(row, place === more.at(-1) && "mt-auto")}
        >
          <Icon name={place.icon} className="size-5.25 shrink-0" />
          {place.name}
        </Link>
      ))}
      <button type="button" onClick={onLock} className={row}>
        <Icon name="lock" className="size-5.25 shrink-0" />
        Lock now
      </button>
    </div>
  )
}
