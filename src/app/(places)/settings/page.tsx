import { PageHeader } from "@/components/patterns/page-header"
import { ComingHere } from "../coming-here"

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" back="/" />
      <ComingHere>The look, home, money, reminders and privacy.</ComingHere>
    </>
  )
}
