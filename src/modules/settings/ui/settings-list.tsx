"use client"

import { Box } from "@/components/patterns/box"
import type { IconName } from "@/components/patterns/icon"
import { RowIcon } from "@/components/patterns/list-row"
import { SettingRow } from "@/components/patterns/setting-row"
import { useListsInWords } from "@/modules/money/ui"
import { definitions, type Settings } from "../domain"
import { InstallRow } from "./install-row"
import { useSettings } from "./use-settings"

const lockInWords = ({ lockAfter }: Settings) =>
  lockAfter === 0
    ? "Locks at once"
    : `Locks after ${lockAfter} ${lockAfter === 1 ? "minute" : "minutes"}`

const labelOf = <K extends "theme" | "sky">(key: K, chosen: Settings[K]) => {
  const { control } = definitions[key]
  const options = control.kind === "switch" ? [] : control.options
  return options.find(({ value }) => value === chosen)?.label ?? ""
}
const lookInWords = ({ theme, sky }: Settings) =>
  `${labelOf("theme", theme)}, ${labelOf("sky", sky).toLowerCase()} sky`

interface SettingsPage {
  title: string
  href: string
  icon: IconName
  /** Answers the usual question without opening the page. Undefined while it is not known. */
  note: string | undefined
}

/** The pages of Settings that are built, and the app itself. */
export function SettingsList() {
  const settings = useSettings()
  const pages: SettingsPage[] = [
    {
      title: "Look",
      href: "/settings/look",
      icon: "look",
      note: settings.is === "there" ? lookInWords(settings.data) : undefined,
    },
    { title: "Money", href: "/settings/money", icon: "money", note: useListsInWords() },
    {
      title: "Privacy and lock",
      href: "/settings/privacy",
      icon: "lock",
      note: settings.is === "there" ? lockInWords(settings.data) : undefined,
    },
    { title: "Your data", href: "/settings/data", icon: "data", note: "Save a copy" },
  ]
  return (
    <Box>
      {pages.map(({ title, href, icon, note }) => (
        <SettingRow
          key={href}
          lead={<RowIcon name={icon} />}
          title={title}
          href={href}
          {...(note !== undefined && { note })}
        />
      ))}
      <InstallRow />
    </Box>
  )
}
