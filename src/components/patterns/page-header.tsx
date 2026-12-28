"use client"

import Link from "next/link"
import { buttonVariants } from "@/components/ui/button"
import { Icon, type IconName } from "./icon"
import { MoreButton } from "./more-button"
import { goBack } from "./pages-before"

interface PageHeaderProps {
  title: string
  /** Of something the owner named, such as an account. */
  icon?: IconName | undefined
  /** For a place that the bar of a phone does not show: where Back leads on a first visit. */
  back?: string
  /** It is inside a place, and the side of a desktop does not lead back from it either. */
  isInside?: boolean
}

/**
 * The title of a page, also in the tab of the browser. A phone also gets Back and More, which a
 * desktop mostly has at its side.
 */
export function PageHeader({ title, icon, back, isInside = false }: PageHeaderProps) {
  return (
    <header className="mb-3.5 flex items-center gap-3">
      {/* Not in `metadata`, which can arrive after the page. Next then announces the place before. */}
      <title>{`${title} · Personal tracker`}</title>
      {back !== undefined && (
        <Link
          href={back}
          onClick={goBack}
          aria-label="Back"
          className={buttonVariants({
            variant: "secondary",
            size: "icon",
            className: isInside ? "" : "wide:hidden",
          })}
        >
          <Icon name="back" />
        </Link>
      )}
      <h1 className="flex min-w-0 flex-1 items-center gap-2.5 font-display text-3xl">
        {icon !== undefined && <Icon name={icon} className="size-6.5 shrink-0" />}
        <span className="min-w-0 wrap-anywhere">{title}</span>
      </h1>
      <MoreButton />
    </header>
  )
}
