import { PageHeader } from "@/components/patterns/page-header"
import { PrivacyRows } from "@/modules/access/ui"
import { SettingsGroup } from "@/modules/settings/ui"

export default function PrivacyPage() {
  return (
    <>
      <PageHeader title="Privacy and lock" back="/settings" />
      <SettingsGroup group="privacy">
        <PrivacyRows />
      </SettingsGroup>
    </>
  )
}
