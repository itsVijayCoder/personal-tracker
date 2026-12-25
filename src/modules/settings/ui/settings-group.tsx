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

/** One page of Settings, drawn from the definitions. What is chosen applies at once. */
export function SettingsGroup({ group }: { group: SettingGroup }) {
  const { data, error, refetch } = useSettings()
  const { mutate } = useSaveSetting()

  if (data === undefined && error !== null) {
    return (
      <Box>
        <div className="py-4">
          <p role="alert">{error.message}</p>
          <Button className="mt-3" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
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
            control={data === undefined ? null : controlFor(definition, data, mutate)}
          />
        ))}
    </Box>
  )
}
