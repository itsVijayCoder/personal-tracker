import { EntryButtons } from "@/modules/entry/ui"
import { SpendingScreen } from "@/modules/money/ui"

export default function MoneyPage() {
  return <SpendingScreen buttons={<EntryButtons />} />
}
