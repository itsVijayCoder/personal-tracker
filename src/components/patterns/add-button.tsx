"use client"

import { Button } from "@/components/ui/button"
import { Icon } from "./icon"

interface AddButtonProps {
  label: string
  /** What the words leave out, for a screen reader. It begins with them. */
  name?: string
  onPress: () => void
}

/** Adds one more to a part of a page, at the end of its title. */
export const AddButton = ({ label, name, onPress }: AddButtonProps) => (
  <Button
    variant="secondary"
    size="sm"
    {...(name !== undefined && { "aria-label": name })}
    onClick={onPress}
  >
    <Icon name="plus" />
    {label}
  </Button>
)
