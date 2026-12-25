import { PageHeader } from "@/components/patterns/page-header"
import { ComingHere } from "../coming-here"

export default function HealthPage() {
  return (
    <>
      <PageHeader title="Health" />
      <ComingHere>Your weight, BMI, waist and sleep.</ComingHere>
    </>
  )
}
