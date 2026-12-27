"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"

const question = "Was this before you checked?"

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

interface BeforeCheckRowProps {
  /** Of the account that was checked today. */
  name: string
  value: boolean
  onChange: (value: boolean) => void
}

/** Whether the balance that somebody typed today had an entry of today in it already. */
export const BeforeCheckRow = ({ name, value, onChange }: BeforeCheckRowProps) => (
  <SettingRow
    title={question}
    note={name}
    control={
      <ChoiceRow
        label={question}
        value={value ? "yes" : "no"}
        onChange={(answer) => {
          onChange(answer === "yes")
        }}
        options={answers}
      />
    }
  />
)
