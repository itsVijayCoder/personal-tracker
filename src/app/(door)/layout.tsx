import type { ReactNode } from "react"
import { Data } from "../data"
import { LaterNotices } from "../later"

/** What comes before the app. It has no navigation, as there is nowhere to go yet. */
export default function DoorLayout({ children }: { children: ReactNode }) {
  return (
    <Data>
      <main>{children}</main>
      <LaterNotices />
    </Data>
  )
}
