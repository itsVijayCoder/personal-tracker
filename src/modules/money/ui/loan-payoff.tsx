"use client"

import type { Answer } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { TryAgain } from "@/components/patterns/try-again"
import { usePreferences } from "@/components/preferences/preferences"
import { plainDayText } from "@/components/text/day"
import { debtOf, type Home, nextPayment } from "@/modules/timeline/domain"
import type { ListedAccount, MoneyLists } from "../domain"
import { Fact } from "./fact"
import { usePayoffWords } from "./payoff-words"

interface LoanPayoffProps {
  account: ListedAccount
  home: Answer<Home>
  lists: MoneyLists
}

/** What is paid next on a loan, when it is gone at that and what it costs until then. */
export const LoanPayoff = (props: LoanPayoffProps) => (
  <Section title="Paying it off">
    <Box>
      <Payments {...props} />
    </Box>
  </Section>
)

function Payments({ account, home, lists }: LoanPayoffProps) {
  if (home.is === "loading") return <RowShapes />
  if (home.is === "failed") return <TryAgain why={home.why} onRetry={home.retry} />
  return <Known {...{ account, lists }} snapshot={home.data.snapshot} />
}

type KnownProps = Omit<LoanPayoffProps, "home"> & { snapshot: Home["snapshot"] }

function Known({ account, lists, snapshot }: KnownProps) {
  const { hidden } = usePreferences()
  const wordsOf = usePayoffWords(snapshot.today)
  const loan = debtOf(snapshot).loans.find(({ id }) => id === account.id)
  const next = nextPayment(snapshot, account.id)
  if (loan === undefined && next === null)
    return <p className="py-3 text-muted-foreground">Its payments are not known yet.</p>
  // Nothing is owed on one that only gives what is paid on the same day.
  const { alone = null, rateKnown = false } = loan ?? {}
  const text = loan === undefined ? "" : wordsOf(loan).text
  // Another account may pay the later ones.
  const payer = lists.accounts.find(({ id }) => id === next?.payerId)?.name ?? "your bank"
  return (
    <>
      {next !== null && (
        <>
          <Fact name="Next payment">{plainDayText(next.date, snapshot.today)}</Fact>
          <Fact name={`Leaves ${payer}`}>
            <Amount value={next.amount} />
          </Fact>
        </>
      )}
      {!hidden && rateKnown && alone?.ends === "on" && (
        <Fact name="Interest until then">
          <Amount value={alone.interest} />
        </Fact>
      )}
      {text !== "" && <p className="py-3 text-sm">{text}</p>}
    </>
  )
}
