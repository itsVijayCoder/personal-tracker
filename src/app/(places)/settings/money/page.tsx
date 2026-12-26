import { PageHeader } from "@/components/patterns/page-header"
import { MoneyRows } from "@/modules/money/ui"

export default function MoneySettingsPage() {
  return (
    <>
      <PageHeader title="Money" back="/settings" />
      <MoneyRows />
    </>
  )
}
