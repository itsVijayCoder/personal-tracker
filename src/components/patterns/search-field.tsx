"use client"

import { Input } from "@/components/ui/input"
import { Icon } from "./icon"

interface SearchFieldProps {
  label: string
  /** What can be found. */
  placeholder: string
  value: string
  onChange: (value: string) => void
}

/** Finds something in the list below it, while it is typed. */
export function SearchField({ label, placeholder, value, onChange }: SearchFieldProps) {
  return (
    <label className="edge flex items-center gap-2.5 rounded-2xl bg-card px-3.5 text-muted-foreground shadow-box focus-within:outline-2 focus-within:outline-ring">
      <Icon name="search" className="size-5 shrink-0" />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={120}
        value={value}
        onValueChange={onChange}
        className="min-h-13 rounded-none bg-transparent p-0 text-[1rem] text-foreground outline-none [&::-webkit-search-cancel-button]:appearance-none"
      />
    </label>
  )
}
