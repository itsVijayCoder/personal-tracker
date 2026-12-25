"use client"

import type { ReactNode } from "react"
import { Box } from "@/components/patterns/box"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  type Choice,
  definitions,
  type SettingDefinition,
  type SettingGroup,
  type SettingKey,
  settingKeys,
  type Settings,
} from "../domain"
import { useSaveSetting } from "./use-save-setting"
import { useSettings } from "./use-settings"

function controlFor<K extends SettingKey>(
  { key, title, control }: SettingDefinition<K>,
  settings: Settings,
  choose: (choice: Choice<K>) => void,
): ReactNode {
  const now = settings[key]
  switch (control.kind) {
    case "switch":
      return (
        <Switch
          checked={now === true}
          onCheckedChange={(on) => {
            choose({ key, value: on as Settings[K] })
          }}
        />
      )
    case "choice":
      return (
        <ChoiceRow
          label={title}
          value={String(now)}
          options={control.options.map(({ value, label }) => ({ value: String(value), label }))}
          onChange={(chosen) => {
            const option = control.options.find(({ value }) => String(value) === chosen)
            if (option !== undefined) choose({ key, value: option.value })
          }}
        />
      )
  }
}

interface SettingsGroupProps {
  group: SettingGroup
  /** More rows of the same page, which are not settings. They are there in any case. */
  children?: ReactNode
}

/** One page of Settings, drawn from the definitions. What is chosen applies at once. */
export function SettingsGroup({ group, children }: SettingsGroupProps) {
  const settings = useSettings()
  const { mutate } = useSaveSetting()

  if (settings.is === "failed") {
    return (
      <Box>
        <div className="py-4">
          <p role="alert">{settings.why}</p>
          <Button className="mt-3" onClick={settings.retry}>
            Try again
          </Button>
        </div>
        {children}
      </Box>
    )
  }
  return (
    <Box>
      {settingKeys
        .map((key) => definitions[key])
        .filter((definition) => definition.group === group)
        .map((definition) => (
          <SettingRow
            key={definition.key}
            title={definition.title}
            note={definition.note}
            // Until the answer is there, the row says nothing about what is chosen.
            control={settings.is === "there" ? controlFor(definition, settings.data, mutate) : null}
          />
        ))}
      {children}
    </Box>
  )
}
