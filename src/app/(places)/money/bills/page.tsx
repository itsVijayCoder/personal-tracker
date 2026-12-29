import { PageHeader } from "@/components/patterns/page-header"
import { BillsAndSubscriptions } from "@/modules/timeline/ui"

export default function BillsPage() {
  return (
    <>
      <PageHeader title="Bills and subscriptions" back="/money/plan" isInside />
      <BillsAndSubscriptions />
    </>
  )
}
