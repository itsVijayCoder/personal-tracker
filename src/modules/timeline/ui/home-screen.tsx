"use client"

import Link from "next/link"
import { type ReactNode, useEffect, useState } from "react"
import { chooseDay, restHome, useHomeView } from "@/client/stores/home"
import { Box } from "@/components/patterns/box"
import { FlatSky } from "@/components/patterns/flat-sky"
import { Horizon } from "@/components/patterns/horizon"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { buttonVariants } from "@/components/ui/button"
import { ahead, type Home, isKnown, type MoneySnapshot } from "../domain"
import { daysInWords, wordsFor } from "./home-words"
import { HomeLists, HowSheet } from "./later"
import { useHome } from "./use-home"

/** What is safe to spend, the thirty days ahead, and what they hold. */
export function HomeScreen() {
  const home = useHome()
  return (
    <>
      <title>Home · Personal tracker</title>
      <h1 className="sr-only">Home</h1>
      {home.is === "there" ? (
        <Known home={home.data} />
      ) : home.is === "loading" ? (
        <>
          <div className="bleed">
            <FlatSky>
              <SkyFigure above="Safe to spend" value={null} />
            </FlatSky>
          </div>
          <HomeLists home={null} />
        </>
      ) : (
        <Unknown>
          <TryAgain why={home.why} onRetry={home.retry} />
        </Unknown>
      )}
    </>
  )
}

/** Without a figure the sky says so. Nothing stands there that could be taken for one. */
function Unknown({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="bleed">
        <FlatSky>
          <SkyFigure above="Safe to spend" below="Not known yet" />
        </FlatSky>
      </div>
      <div className="mt-3.5">
        <Box>{children}</Box>
      </div>
    </>
  )
}

function Known({ home }: { home: Home }) {
  const { snapshot } = home
  const [isHowOpen, setHowOpen] = useState(false)
  useEffect(() => restHome, [snapshot.today])
  if (!isKnown(snapshot))
    return (
      <Unknown>
        <div className="py-4">
          <p>Add the account you spend from, and this says what is safe to spend.</p>
          <Link href="/settings/accounts" className={buttonVariants({ className: "mt-3" })}>
            Add an account
          </Link>
        </div>
      </Unknown>
    )
  return (
    <>
      <div className="bleed">
        <Sky
          snapshot={snapshot}
          onHow={() => {
            setHowOpen(true)
          }}
        />
      </div>
      <HomeLists home={home} />
      <HowSheet snapshot={snapshot} open={isHowOpen} onOpenChange={setHowOpen} />
    </>
  )
}

/**
 * All of Home worked out, and its days as the line shows them. It stands apart from the chosen day,
 * or the compiler would work it all out again for each day that a finger passes.
 */
function useAhead(snapshot: MoneySnapshot) {
  const write = useWriteAmount()
  const all = ahead(snapshot)
  const words = daysInWords({ snapshot, ahead: all, write })
  const days = all.days.map(({ balance, withAwaited, sky }, at) => {
    const { name = "", label } = words[at] ?? {}
    return {
      ...{ amount: balance, withAwaited, name },
      sky: at === 0 ? all.sky : sky,
      ...(label !== undefined && { label }),
    }
  })
  return { all, days }
}

function Sky({ snapshot, onHow }: { snapshot: MoneySnapshot; onHow: () => void }) {
  const { day, hasLooked } = useHomeView()
  const write = useWriteAmount()
  const { cushion } = snapshot.settings
  const { all, days } = useAhead(snapshot)
  const { above, amount, below } = wordsFor({ snapshot, ahead: all, day, write })
  return (
    <Horizon
      title="Balance over the next 30 days"
      days={days}
      value={day}
      onChange={chooseDay}
      guide={cushion > 0 ? { amount: cushion, label: `Your ${write(cushion)} cushion` } : undefined}
      hint="Drag to look ahead"
      isHintShown={!hasLooked}
    >
      <SkyFigure
        above={above}
        {...(day === 0 && { ask: { label: "How?", onPress: onHow } })}
        value={amount}
        below={below}
        isFollowing={day !== 0}
      />
    </Horizon>
  )
}
