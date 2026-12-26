import { PageHeader } from "@/components/patterns/page-header"
import { TypeList } from "@/modules/money/ui"

export default function TypesPage() {
  return (
    <>
      <PageHeader title="Account types" back="/settings/money" />
      <p className="mb-3 text-muted-foreground">
        Name a type anything. Its behaviour decides the sums.
      </p>
      <TypeList />
    </>
  )
}
