import { PageHeader } from "@/components/patterns/page-header"
import { ComingHere } from "./coming-here"
import { LaterAppStatus } from "./later"

export default function HomePage() {
  return (
    <>
      <PageHeader title="Home" />
      <ComingHere>What is safe to spend, what is coming, and what needs a decision.</ComingHere>
      <div className="mt-6 text-muted-foreground">
        <LaterAppStatus />
      </div>
    </>
  )
}
