"use client"

import { usePreferences } from "@/components/preferences/preferences"
import { RowIcon } from "./list-row"
import type { Places } from "./places"
import { ResponsiveSheet } from "./responsive-sheet"
import { SettingRow } from "./setting-row"

interface MoreMenuProps {
  places: Places["more"]
  open: boolean
  onOpenChange: (open: boolean) => void
  onLock: () => void
  /** Hides every figure, or shows them again. */
  onHide: (hidden: boolean) => void
}

/** What a phone has no room for in its bar. */
export function MoreMenu({ places, open, onOpenChange, onLock, onHide }: MoreMenuProps) {
  const hidden = usePreferences((preferences) => preferences.hidden)
  const close = () => {
    onOpenChange(false)
  }
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="More">
      <div className="-mt-2.5 divide-y divide-border">
        {places.map(({ name, note, href, icon }) => (
          <SettingRow
            key={href}
            lead={<RowIcon name={icon} />}
            title={name}
            note={note}
            href={href}
            onPress={close}
          />
        ))}
        <SettingRow
          lead={<RowIcon name="eye" />}
          title={hidden ? "Show amounts" : "Hide amounts"}
          note="For when someone is next to you"
          onPress={() => {
            onHide(!hidden)
            close()
          }}
        />
        <SettingRow
          lead={<RowIcon name="lock" />}
          title="Lock now"
          note="Then unlock with your fingerprint"
          onPress={onLock}
        />
      </div>
    </ResponsiveSheet>
  )
}
