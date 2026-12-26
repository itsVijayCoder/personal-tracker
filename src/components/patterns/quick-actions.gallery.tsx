import type { GalleryEntry } from "@/components/gallery/entry"
import { QuickActions } from "./quick-actions"

const nothing = () => undefined

export const quickActions: GalleryEntry = {
  name: "quick-actions",
  states: {
    "Three ways in": () => (
      <QuickActions
        label="Add"
        actions={[
          { icon: "minus", label: "Expense", onPress: nothing },
          { icon: "plus", label: "Income", onPress: nothing },
          { icon: "swap", label: "Transfer", onPress: nothing },
        ]}
      />
    ),
  },
}
