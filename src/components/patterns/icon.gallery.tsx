import type { GalleryEntry } from "@/components/gallery/entry"
import { Icon, iconNames } from "./icon"

export const icon: GalleryEntry = {
  name: "icon",
  states: {
    All: () => (
      <ul className="flex flex-wrap gap-4 text-xs">
        {iconNames.map((name) => (
          <li key={name} className="grid justify-items-center gap-1">
            <Icon name={name} className="size-6" />
            {name}
          </li>
        ))}
      </ul>
    ),
  },
}
