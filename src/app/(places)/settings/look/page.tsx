import { LookPreview } from "@/components/patterns/look-preview"
import { PageHeader } from "@/components/patterns/page-header"
import { SettingsGroup } from "@/modules/settings/ui"

export default function LookSettingsPage() {
  return (
    <>
      <PageHeader title="Look" back="/settings" />
      <LookPreview />
      <SettingsGroup group="look" />
    </>
  )
}
