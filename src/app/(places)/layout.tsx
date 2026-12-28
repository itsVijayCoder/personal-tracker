import type { ReactNode } from "react"
import { Data } from "../data"
import { LaterNotices } from "../later"
import { Shell } from "./shell"

export default function PlacesLayout({ children }: { children: ReactNode }) {
  return (
    <Data>
      <Shell>
        <main>{children}</main>
      </Shell>
      <LaterNotices />
    </Data>
  )
}
