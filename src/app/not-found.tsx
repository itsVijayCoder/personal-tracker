import Link from "next/link"
import { LowerCaseAddress } from "./lower-case-address"

export default function NotFoundPage() {
  return (
    <main className="mx-auto max-w-180 px-5 pt-16">
      <title>Nothing here · Personal tracker</title>
      <LowerCaseAddress />
      <h1 className="font-display text-3xl">There is nothing here</h1>
      <p className="mt-3.5">
        <Link href="/" className="font-semibold underline">
          Go to the start
        </Link>
      </p>
    </main>
  )
}
