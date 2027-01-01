"use client"

import { openEntryWith } from "@/client/stores/entry"
import { useAnswerOfToday } from "@/client/use-answer"
import { Box } from "@/components/patterns/box"
import { ButtonPair } from "@/components/patterns/button-pair"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { usePreferences } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import { draftFrom, draftToPayBack, usualBank } from "@/modules/entry/domain"
import type { ListedPerson, MoneyLists } from "@/modules/money/domain"
import { EntryRows } from "@/modules/money/ui"
import { addMonths, type DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { type MoneySnapshot, payingBack, repeatingIn, timelineContracts } from "../domain"
import type { ItemAbout } from "./item-sheet"
import { EvenSheet, ItemSheet } from "./later"
import { RepeatingRows } from "./repeating-rows"

interface OnePersonProps {
  person: ListedPerson
  lists: MoneyLists
}

/** Everything about one person below their name. */
export function OnePerson({ person, lists }: OnePersonProps) {
  const { id, name, balance } = person
  const { hidden } = usePreferences()
  const figures = useAnswerOfToday(timelineContracts.moneySnapshot, {})
  const snapshot = figures.is === "there" ? figures.data : null
  // It stays when nothing is open any more: an answer that was lost is still to be asked about.
  const even = useSheet<string>()
  const below = hidden
    ? `Open with ${name}.`
    : balance === 0
      ? `Nothing is open with ${name}.`
      : balance > 0
        ? `${name} owes you this.`
        : `You owe ${name} this.`
  return (
    <>
      <SkyFigure
        value={Math.abs(balance)}
        below={<span className="text-base font-normal text-muted-foreground">{below}</span>}
      />
      <div className="mt-3.5">
        {snapshot !== null && <Actions {...{ person, lists, snapshot }} onEven={even.show} />}
        <EvenSheet sheet={even} />
      </div>
      <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
        <div className="min-w-0">
          <Section title="Planned">
            <Box>
              {figures.is === "loading" ? (
                <RowShapes />
              ) : figures.is === "failed" ? (
                <TryAgain why={figures.why} onRetry={figures.retry} />
              ) : (
                <Planned {...{ person, lists }} snapshot={figures.data} />
              )}
            </Box>
          </Section>
        </div>
        <div className="min-w-0">
          <Section title="Entries">
            <Box>
              <EntryRows
                of={{ show: id }}
                {...{ lists }}
                first={6}
                here={name}
                empty="No entries yet."
              />
            </Box>
          </Section>
        </div>
      </div>
    </>
  )
}

interface PartProps extends OnePersonProps {
  snapshot: MoneySnapshot
}

interface ActionsProps extends PartProps {
  onEven: (personId: string) => void
}

/** What brings it to nothing: money that came or went, or nothing that ever will. */
function Actions({ person, lists, snapshot: { today }, onEven }: ActionsProps) {
  const { id: personId, balance } = person
  const start = (): { id: string; today: DateKey } => ({ id: newId(), today })
  if (balance === 0) {
    const bank = usualBank(lists)
    return (
      <Button
        variant="secondary"
        size="wide"
        disabled={bank === null}
        onClick={() => {
          if (bank !== null) openEntryWith({ ...draftFrom(bank, start()), toAccountId: personId })
        }}
      >
        Lend or borrow
      </Button>
    )
  }
  const pay = (how: "all" | "part") => () => {
    openEntryWith(draftToPayBack(person, lists, { ...start(), how }))
  }
  return (
    <>
      <ButtonPair isThree>
        <Button onClick={pay("all")}>Paid back</Button>
        <Button variant="secondary" onClick={pay("part")}>
          A part of it
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            onEven(personId)
          }}
        >
          Call it even
        </Button>
      </ButtonPair>
    </>
  )
}

/** What is to move between you on a day to come, and a day for what has none. */
function Planned({ person, lists, snapshot }: PartProps) {
  const sheet = useSheet<ItemAbout>()
  const { today } = snapshot
  const { id, balance } = person
  // What is changed to go to somebody else has its open days with the one who had it until then.
  const items = snapshot.items.filter(
    ({ item }) => item.accountId === id || item.toAccountId === id,
  )
  const all = repeatingIn({ ...snapshot, items })
  const isPlanned = payingBack(snapshot, person).length > 0
  return (
    <>
      {all.length > 0 && <RepeatingRows {...{ all, today }} onOpen={sheet.show} />}
      {all.length === 0 && balance === 0 && (
        <p className="py-3 text-sm text-muted-foreground">Nothing is planned between you.</p>
      )}
      {balance !== 0 && !isPlanned && (
        <div className="py-3">
          <p className="text-sm text-muted-foreground">No day to pay it back.</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              const about = { id: newId(), today, how: "all" } as const
              const draft = draftToPayBack(person, lists, about)
              openEntryWith({ ...draft, date: addMonths(today, 1) })
            }}
          >
            Set a day
          </Button>
        </div>
      )}
      <ItemSheet sheet={sheet} />
    </>
  )
}
