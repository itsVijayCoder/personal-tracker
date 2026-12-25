import { PageHeader } from "@/components/patterns/page-header"
import { ComingHere } from "../coming-here"

export default function IdeasPage() {
  return (
    <>
      <PageHeader title="Ideas" />
      <ComingHere>Ideas in progress, next and parked.</ComingHere>
    </>
  )
}
