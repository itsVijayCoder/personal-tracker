"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { buttonVariants } from "@/components/ui/button"
import { Icon } from "./icon"

interface SectionLinkProps {
  href: string
  /** What the words leave out, for a screen reader. It begins with them. */
  label?: string
  onPress?: () => void
  children: ReactNode
}

/** Leads from the title of a part to the page with all of it. */
export function SectionLink({ href, label, onPress, children }: SectionLinkProps) {
  return (
    <Link
      href={href}
      {...(label !== undefined && { "aria-label": label })}
      {...(onPress && { onClick: onPress })}
      className={buttonVariants({ variant: "secondary", size: "sm", className: "pr-2 pl-3" })}
    >
      {children}
      <Icon name="forward" />
    </Link>
  )
}
