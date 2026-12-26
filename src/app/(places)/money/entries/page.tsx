import { Suspense } from "react"
import { PageHeader } from "@/components/patterns/page-header"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { AllEntries } from "@/modules/money/ui"

export default function EntriesPage() {
  return (
    <>
      <PageHeader title="All entries" back="/money" isInside />
      {/* The filter comes from the address, which a fixed page does not know. */}
      <Suspense fallback={<RowsLoading />}>
        <AllEntries />
      </Suspense>
    </>
  )
}
