import Link from "next/link"
import { LowerCaseAddress } from "./lower-case-address"

export default function NotFoundPage() {
  return (
    <main>
      <LowerCaseAddress />
      <h1>There is nothing here</h1>
      <p>
        <Link href="/">Go to the start</Link>
      </p>
    </main>
  )
}
