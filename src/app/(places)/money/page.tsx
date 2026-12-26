import { PageHeader } from "@/components/patterns/page-header"
import { EntryButtons } from "@/modules/entry/ui"
import { AllEntriesLink } from "@/modules/money/ui"
import { ComingHere } from "../coming-here"

export default function MoneyPage() {
  return (
    <>
      <PageHeader title="Money" />
      <EntryButtons />
      <div className="mt-3.5">
        <AllEntriesLink />
      </div>
      <div className="mt-3.5">
        <ComingHere>Your spending, your accounts and your plan.</ComingHere>
      </div>
    </>
  )
}
