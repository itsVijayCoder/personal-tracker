import { PageHeader } from "@/components/patterns/page-header"
import { SettingsList } from "@/modules/settings/ui"

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" back="/" />
      <SettingsList />
    </>
  )
}
