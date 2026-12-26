"use client"

import { useRef, useState } from "react"
import { install } from "@/client/stores/install"
import { ListRow, RowIcon } from "@/components/patterns/list-row"
import { SettingRow } from "@/components/patterns/setting-row"
import type { InstallState } from "./install-state"
import { InstallSheet } from "./later"
import { useInstallState } from "./use-install-state"

const notes: Record<InstallState, string> = {
  running: "It is installed, and you are using it.",
  offered: "Puts it with the other apps of this device",
  // An offer of a tab that lay open while the app was installed elsewhere opens no question.
  asking: "Answer the question of the browser. If you see none, load this page again.",
  refused: "Not installed. You can choose again when the browser offers it next.",
  installed: "It is installed. You find it with your other apps.",
  "home-screen": "How to put it on the Home Screen",
  dock: "How to put it in the Dock",
  "menu-of-chrome":
    "This browser has not offered it. It may be installed already. Otherwise look in its menu for “Install”, on a computer under “Cast, save, and share”.",
  "menu-of-firefox-on-android": "In the menu of Firefox: “Add app to Home screen”",
  "address-bar-of-firefox":
    "If Firefox shows “Add tab to taskbar” in the address bar, that does it.",
  "not-offered": "This browser has not offered it. It may be installed already.",
  cannot: "This browser cannot install it. Chrome and Edge can, and Safari on Apple devices.",
}

const title = "Install app"

/** Says where installing the app stands here. It can be pressed only where that does something. */
export function InstallRow() {
  const state = useInstallState()
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)

  const about = {
    lead: <RowIcon name="phone" />,
    title,
    ...(state !== null && { note: notes[state] }),
  }
  const showsSteps = state === "home-screen" || state === "dock"
  return (
    <div ref={row} role="group" aria-label={title} aria-live="polite" tabIndex={-1}>
      {state === "offered" ? (
        <SettingRow
          {...about}
          onPress={() => {
            // The button goes, and the keyboard stays where it was.
            row.current?.focus()
            void install()
          }}
        />
      ) : showsSteps ? (
        <>
          <SettingRow
            {...about}
            onPress={() => {
              setOpen(true)
            }}
          />
          <InstallSheet to={state} open={open} onOpenChange={setOpen} />
        </>
      ) : (
        <ListRow {...about} />
      )}
    </div>
  )
}
