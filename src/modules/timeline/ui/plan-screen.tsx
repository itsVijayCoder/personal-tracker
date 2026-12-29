"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { Box } from "@/components/patterns/box"
import { PartsInSky } from "@/components/patterns/parts-in-sky"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { usePreferences } from "@/components/preferences/preferences"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { buttonVariants } from "@/components/ui/button"
import { MoneySky } from "@/modules/money/ui"
import { ahead, isKnown, type MoneySnapshot, planBar, type PlanPart } from "../domain"
import { wordsFor } from "./home-words"
import { PlanLists } from "./later"
import { useHome } from "./use-home"

const above = "Safe to spend"
const current = "/money/plan"

/** What the money there is, is for, and all that is planned. */
export function PlanScreen() {
  const home = useHome()
  if (home.is === "loading")
    return (
      <>
        <MoneySky current={current}>
          <SkyFigure above={above} value={null} />
        </MoneySky>
        <RowsLoading />
      </>
    )
  if (home.is === "failed")
    return (
      <Unknown>
        <TryAgain why={home.why} onRetry={home.retry} />
      </Unknown>
    )
  const { snapshot } = home.data
  if (!isKnown(snapshot))
    return (
      <>
        <Unknown>
          <div className="py-4">
            <p>Add the account you spend from, and this says what your money is for.</p>
            <Link href="/settings/accounts" className={buttonVariants({ className: "mt-3" })}>
              Add an account
            </Link>
          </div>
        </Unknown>
        {/* What is planned and saved for needs no account that counts. */}
        {snapshot.accounts.length > 0 && <PlanLists snapshot={snapshot} />}
      </>
    )
  return (
    <>
      <Bar snapshot={snapshot} />
      <PlanLists snapshot={snapshot} />
    </>
  )
}

const Unknown = ({ children }: { children: ReactNode }) => (
  <>
    <MoneySky current={current}>
      <SkyFigure above={above} below="Not known yet" />
    </MoneySky>
    <div className="relative">
      <Box>{children}</Box>
    </div>
  </>
)

const looks = {
  bills: { label: "Bills", colour: "part-1" },
  cards: { label: "Cards", colour: "part-2" },
  cushion: { label: "Cushion", colour: "part-3" },
  safe: { label: "Safe", colour: "part-4" },
} as const satisfies Record<PlanPart["of"], object>

/** The figure of Home, under the same sky, and the bar that it is a part of. */
function Bar({ snapshot }: { snapshot: MoneySnapshot }) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const all = ahead(snapshot)
  const { amount, below } = wordsFor({ snapshot, ahead: all, day: 0, write })
  const { parts, over } = planBar(all.safe)
  return (
    <MoneySky
      current={current}
      warmth={all.sky}
      chart={
        <PartsInSky
          label="What your money is for"
          parts={parts.map(({ of, amount }) => ({ key: of, value: amount, ...looks[of] }))}
        />
      }
    >
      <SkyFigure
        above={above}
        value={amount}
        // Hidden, it says no more than Home does.
        below={
          over > 0 && !hidden ? `Bills and cards are ${write(over)} more than you have` : below
        }
      />
    </MoneySky>
  )
}
