"use client"

import type { ReactNode } from "react"
import { SkyHeader } from "@/components/patterns/sky-header"

/** The pages of Money that are built. */
const views = [
  { name: "Spending", href: "/money" },
  { name: "Income", href: "/money/income" },
  { name: "Accounts", href: "/money/accounts" },
  { name: "Plan", href: "/money/plan" },
]

interface MoneySkyProps {
  current: "/money" | "/money/income" | "/money/accounts" | "/money/plan"
  children: ReactNode
  chart?: ReactNode
  warmth?: number
}

/** The top of every page of Money. */
export const MoneySky = (props: MoneySkyProps) => (
  <div className="bleed">
    <SkyHeader title="Money" views={views} {...props} />
  </div>
)
