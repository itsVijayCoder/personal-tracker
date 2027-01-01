"use client"

import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import { type ReactNode, useState } from "react"
import { OpenMore } from "./more-button"
import type { Places } from "./places"
import { showWhatTabReached } from "./show-what-tab-reached"
import { SideNav } from "./side-nav"
import { TabBar } from "./tab-bar"

/*
 * Sheets are a third of the scripts, and a page works without them. So they arrive right after it.
 * Pressed before that, a sheet opens when it is there.
 */
const MoreMenu = dynamic(() => import("./more-menu").then((file) => file.MoreMenu), { ssr: false })

interface AppShellProps {
  places: Places
  onAdd: () => void
  onLock: () => void
  onHide: (hidden: boolean) => void
  children: ReactNode
}

/** Around every place: the navigation, and what opens from anywhere. */
export function AppShell({ places, onAdd, onLock, onHide, children }: AppShellProps) {
  const path = usePathname()
  const [isMoreOpen, setMoreOpen] = useState(false)

  return (
    <OpenMore
      value={() => {
        setMoreOpen(true)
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
          <SideNav places={places} path={path} onAdd={onAdd} onLock={onLock} />
        </nav>
        <div
          id="content"
          tabIndex={-1}
          onKeyUp={showWhatTabReached}
          className="min-w-0 flex-1 pt-(--page-top) pr-(--page-right) pb-[calc(58px+3.25rem+var(--safe-bottom))] pl-(--page-left) outline-none [--page-left:calc(20px+var(--safe-left))] [--page-right:calc(20px+var(--safe-right))] [--page-top:calc(16px+var(--safe-top))] wide:pb-7.5 wide:[--page-left:26px] wide:[--page-right:calc(26px+var(--safe-right))] wide:[--page-top:26px]"
        >
          {children}
        </div>
        <nav
          aria-label="Main"
          className="fixed right-[calc(12px+var(--safe-right))] bottom-[calc(var(--safe-bottom)-4px)] left-[calc(12px+var(--safe-left))] z-10 wide:hidden"
        >
          <TabBar places={places.bar} path={path} onAdd={onAdd} />
        </nav>
      </div>
      <MoreMenu
        open={isMoreOpen}
        onOpenChange={setMoreOpen}
        places={places.more}
        onLock={onLock}
        onHide={onHide}
      />
    </OpenMore>
  )
}
