"use client"

import Link from "next/link"
import { createContext, type MouseEvent, use } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Icon } from "./icon"
import { pagesBefore } from "./pages-before"

/** Opens what More holds. The shell around the page gives it. */
export const OpenMore = createContext<(() => void) | undefined>(undefined)

interface PageHeaderProps {
  title: string
  /** For a place that the bar of a phone does not show: where Back leads on a first visit. */
  back?: string
}

/**
 * The title of a page, also in the tab of the browser. A phone also gets Back and More, which a
 * desktop has at its side.
 */
export function PageHeader({ title, back }: PageHeaderProps) {
  const openMore = use(OpenMore)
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
            className: "wide:hidden",
          })}
        >
          <Icon name="back" />
        </Link>
      )}
      <h1 className="min-w-0 flex-1 font-display text-3xl wrap-anywhere">{title}</h1>
      {openMore && (
        <Button
          variant="secondary"
          size="icon"
          aria-label="More"
          onClick={openMore}
          className="wide:hidden"
        >
          <Icon name="menu" />
        </Button>
      )}
    </header>
  )
}

/** To the page before, if it is ours. Otherwise the link is followed. */
function goBack(event: MouseEvent) {
  if (pagesBefore() === 0) return
  event.preventDefault()
  window.history.back()
}
