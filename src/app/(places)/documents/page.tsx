import { PageHeader } from "@/components/patterns/page-header"
import { ComingHere } from "../coming-here"

export default function DocumentsPage() {
  return (
    <>
      <PageHeader title="Documents" back="/" />
      <ComingHere>Everything that expires, soonest first.</ComingHere>
    </>
  )
}
