import { cn } from "cn"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Icon } from "./icon"
import { isAt, type Place, type Places } from "./places"

interface TabBarProps {
  places: Places["bar"]
  path: string | null
  onAdd: () => void
}

/** Behind the current place. Classes, because the content policy refuses styles inside a page. */
const positions = ["", "translate-x-full", "translate-x-[300%]", "translate-x-[400%]"]

/** The places of a phone, in reach of a thumb, with Add in the middle. */
export function TabBar({ places, path, onAdd }: TabBarProps) {
  const at = places.findIndex((place) => isAt(place, path))
  const tab = (place: Place) => <Tab key={place.href} place={place} current={isAt(place, path)} />
  return (
    <div className="edge @container rounded-[32px] bg-glass shadow-bar backdrop-blur-[18px] backdrop-saturate-[1.7]">
      <div className="relative grid grid-cols-5 items-center p-1.25">
        <span
          aria-hidden
          className={cn(
            "edge absolute inset-y-1.25 left-1.25 w-[calc((100%-10px)/5)] rounded-[27px] bg-tab-current transition-transform duration-(--time-content) ease-out",
            positions[at] ?? "opacity-0",
          )}
        />
        {places.slice(0, 2).map(tab)}
        <Button
          size="icon"
          aria-label="Add"
          onClick={onAdd}
          className="mx-auto size-13 [&_svg]:size-6.25"
        >
          <Icon name="plus" />
        </Button>
        {places.slice(2).map(tab)}
      </div>
    </div>
  )
}

function Tab({ place: { name, href, icon }, current }: { place: Place; current: boolean }) {
  return (
    <Link
      href={href}
      {...(current && { "aria-current": "page" })}
      className={cn(
        "relative flex min-h-12.5 flex-col items-center justify-center gap-0.5 rounded-[27px] font-semibold",
        // Large text grows until the longest name fills its place in the bar.
        "text-[length:min(var(--text-2xs),5cqi)]",
        current ? "text-foreground" : "text-tab",
      )}
    >
      <Icon name={icon} className="size-5.5" />
      {name}
    </Link>
  )
}
