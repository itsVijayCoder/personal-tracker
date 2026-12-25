"use client"

import { Box } from "@/components/patterns/box"
import type { IconName } from "@/components/patterns/icon"
import { RowIcon } from "@/components/patterns/list-row"
import { SettingRow } from "@/components/patterns/setting-row"
import type { Settings } from "../domain"
import { useSettings } from "./use-settings"

/** The pages of Settings that are built. `says` answers the usual question without opening one. */
const pages: { title: string; href: string; icon: IconName; says: (now: Settings) => string }[] = [
  {
    title: "Privacy and lock",
    href: "/settings/privacy",
    icon: "lock",
    says: ({ lockAfter }) =>
      lockAfter === 0
        ? "Locks at once"
        : `Locks after ${lockAfter} ${lockAfter === 1 ? "minute" : "minutes"}`,
  },
]

export function SettingsList() {
  const settings = useSettings()
  return (
    <Box>
      {pages.map(({ title, href, icon, says }) => (
        <SettingRow
          key={href}
          lead={<RowIcon name={icon} />}
          title={title}
          href={href}
          {...(settings.is === "there" && { note: says(settings.data) })}
        />
      ))}
    </Box>
  )
}
