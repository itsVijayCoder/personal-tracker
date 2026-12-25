"use client"

import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import { type ReactNode, useState } from "react"
import { OpenMore } from "./page-header"
import type { Places } from "./places"
import { SideNav } from "./side-nav"
import { TabBar } from "./tab-bar"

/*
 * The sheets are a third of the scripts, and a page works without them. So they arrive right after
 * it. Pressed before that, a sheet opens when it is there.
 */
const MoreMenu = dynamic(() => import("./more-menu").then((file) => file.MoreMenu), { ssr: false })
const ResponsiveSheet = dynamic(
  () => import("./responsive-sheet").then((file) => file.ResponsiveSheet),
  { ssr: false },
)

interface AppShellProps {
  places: Places
  /** What the sheet of Add holds. */
  add: ReactNode
  onLock: () => void
  children: ReactNode
}

/** Around every place: the navigation, and the sheets that open from anywhere. */
export function AppShell({ places, add, onLock, children }: AppShellProps) {
  const path = usePathname()
  const [opened, setOpened] = useState<"add" | "more">()
  const opens = (what: "add" | "more") => ({
    open: opened === what,
    onOpenChange: (open: boolean) => {
      setOpened(open ? what : undefined)
    },
  })
  const openAdd = () => {
    setOpened("add")
  }

  return (
    <OpenMore
      value={() => {
        setOpened("more")
      }}
    >
      <div className="wide:flex">
        <a
          href="#content"
          className="fixed top-3 left-3 z-10 grid min-h-11 place-items-center rounded-md bg-secondary px-4 font-semibold not-focus-visible:sr-only max-wide:hidden"
        >
          Skip to the page
        </a>
        <nav
          aria-label="Main"
          // In rem, so that its names have room when text is large.
          className="sticky top-0 h-dvh w-[calc(11rem+var(--safe-left))] shrink-0 overflow-y-auto border-r border-border pt-[calc(16px+var(--safe-top))] pr-3 pb-[calc(2px+var(--safe-bottom))] pl-[calc(12px+var(--safe-left))] max-wide:hidden"
        >
          <SideNav places={places} path={path} onAdd={openAdd} onLock={onLock} />
        </nav>
        <div
          id="content"
          tabIndex={-1}
          className="min-w-0 flex-1 pt-[calc(16px+var(--safe-top))] pr-[calc(20px+var(--safe-right))] pb-[calc(110px+var(--safe-bottom))] pl-[calc(20px+var(--safe-left))] outline-none wide:px-6.5 wide:pt-6.5 wide:pr-[calc(26px+var(--safe-right))] wide:pb-7.5"
        >
          {children}
        </div>
        <nav
          aria-label="Main"
          className="fixed right-[calc(12px+var(--safe-right))] bottom-[calc(var(--safe-bottom)-4px)] left-[calc(12px+var(--safe-left))] z-10 wide:hidden"
        >
          <TabBar places={places.bar} path={path} onAdd={openAdd} />
        </nav>
      </div>
      <ResponsiveSheet {...opens("add")} title="Add" size="full">
        {add}
      </ResponsiveSheet>
      <MoreMenu {...opens("more")} places={places.more} onLock={onLock} />
    </OpenMore>
  )
}
