"use client"

import { Checkbox } from "@/components/ui/checkbox"
import { Icon } from "./icon"

interface CheckRowProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

/** Something that somebody confirms. The words can be pressed too. */
export function CheckRow({ label, checked, onChange }: CheckRowProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 font-medium">
      <Checkbox checked={checked} onCheckedChange={onChange}>
        <Icon name="check" className="size-4" />
      </Checkbox>
      {label}
    </label>
  )
}
