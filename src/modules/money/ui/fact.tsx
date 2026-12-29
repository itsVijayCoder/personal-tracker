"use client"

import type { ReactNode } from "react"
import { ListRow } from "@/components/patterns/list-row"

/** One thing that is known of an account, as a line of its box. */
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <ListRow isSlim tone="sum" title={name} value={children} />
)
