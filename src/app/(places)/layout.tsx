import type { ReactNode } from "react"
import { AppShell } from "@/components/patterns/app-shell"
import { places } from "../places"
import { LaterUndoToast } from "./later"

export default function PlacesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppShell
        places={places}
        add={
          <p className="text-muted-foreground">
            Expenses, income, transfers, weight, ideas and documents will be added here.
          </p>
        }
      >
        <main>{children}</main>
      </AppShell>
      <LaterUndoToast />
    </>
  )
}
