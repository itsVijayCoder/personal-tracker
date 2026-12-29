"use client"

import { Suspense } from "react"
import { Box } from "@/components/patterns/box"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import type { Paise } from "@/shared/money"
import { haveIn, type ListedAccount, type MoneyLists, wealthIn } from "../domain"
import { AccountsBelow } from "./later"
import { MoneySky } from "./money-sky"
import { useLists } from "./use-lists"

const above = "What you have"

/** Every account, what is in it and what became of it all. */
export function AccountsScreen() {
  const lists = useLists()
  if (lists.is === "there") return <Known lists={lists.data} />
  return (
    <>
      <MoneySky current="/money/accounts">
        {lists.is === "loading" ? (
          <SkyFigure above={above} value={null} />
        ) : (
          <SkyFigure above={above} below="Not known yet" />
        )}
      </MoneySky>
      <div className="relative">
        {lists.is === "loading" ? (
          <RowsLoading />
        ) : (
          <Box>
            <TryAgain why={lists.why} onRetry={lists.retry} />
          </Box>
        )}
      </div>
    </>
  )
}

function Known({ lists }: { lists: MoneyLists }) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const { accounts, people } = lists
  return (
    <>
      <MoneySky current="/money/accounts">
        <SkyFigure
          above={above}
          value={haveIn(wealthIn([...accounts, ...people]))}
          below={onCards(accounts, { write, hidden })}
        />
      </MoneySky>
      {/* Which account is in front is in the address, which a fixed page does not know at first. */}
      <div className="relative">
        <Suspense fallback={<RowsLoading />}>
          <AccountsBelow lists={lists} />
        </Suspense>
      </div>
    </>
  )
}

/**
 * What is owed on cards, or where the money is for somebody without one. Somebody who hides amounts
 * tells nobody either whether a card owes anything, or which one.
 */
function onCards(
  accounts: readonly ListedAccount[],
  { write, hidden }: { write: (amount: Paise) => string; hidden: boolean },
): string {
  const open = accounts.filter(({ closed }) => !closed)
  const cards = open.filter(({ card }) => card !== null)
  const all = `your ${cards.length === 1 ? "card" : "cards"}`
  if (hidden && cards.length > 0) return `${write(0)} owed on ${all}`
  const owing = cards.filter(({ balance }) => balance < 0)
  const [one] = owing
  if (one !== undefined) {
    return `${write(0 - wealthIn(open).cards)} owed on ${owing.length === 1 ? one.name : `${owing.length} cards`}`
  }
  if (cards.length > 0) return `nothing owed on ${all}`
  return `in ${open.length} ${open.length === 1 ? "account" : "accounts"}`
}
