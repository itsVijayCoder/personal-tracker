import type { ComponentType } from "react"
import type { IconName } from "@/components/patterns/icon"
import { MoneyForm } from "./money-form"

/** One area of the Add screen. */
interface EntryForm {
  id: "money" | "health" | "idea" | "document" | "reminder"
  label: string
  icon: IconName
  Form: ComponentType
}

/** In the order of the design. A second one brings the row that switches between them. */
export const forms: readonly [EntryForm, ...EntryForm[]] = [
  { id: "money", label: "Money", icon: "money", Form: MoneyForm },
]
