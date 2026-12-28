import { PageHeader } from "@/components/patterns/page-header"
import { CopyRows } from "@/modules/settings/ui"

export default function DataSettingsPage() {
  return (
    <>
      <PageHeader title="Your data" back="/settings" />
      <CopyRows />
    </>
  )
}
