import Link from "next/link"

export default function NotFoundPage() {
  return (
    <main>
      <h1>There is nothing here</h1>
      <p>
        <Link href="/">Go to the start</Link>
      </p>
    </main>
  )
}
