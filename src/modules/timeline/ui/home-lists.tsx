"use client"

import { backToToday, useHomeView } from "@/client/stores/home"
import { Amount } from "@/components/patterns/amount"
import { AreaDot } from "@/components/patterns/area-dot"
import { Box } from "@/components/patterns/box"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { wholeDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { ahead, type ComingRow, comingIn, type Home } from "../domain"
import { tiles } from "./tiles"
import { dueWords } from "./words"

/** Below the horizon: at rest what there is, on a chosen day only what that day holds. */
export function HomeLists({ home }: { home: Home | null }) {
  const day = useHomeView((view) => view.day)
  if (home === null) return <RowsLoading />
  const { snapshot, glance, addedToday } = home
  const { days } = ahead(snapshot)
  const chosen = day === 0 ? undefined : days[day]
  if (chosen !== undefined) {
    const rows = comingIn([chosen], snapshot)
    return (
      <div className="wide:max-w-1/2">
        <Section
          title={wholeDayText(chosen.date)}
          action={
            <Button variant="secondary" size="sm" className="px-2.5" onClick={backToToday}>
              Back to today
            </Button>
          }
        >
          <Box>
            {rows.length === 0 ? (
              <p className="py-3 text-muted-foreground">Nothing planned.</p>
            ) : (
              rows.map((row) => <Coming key={row.id} row={row} />)
            )}
          </Box>
        </Section>
      </div>
    )
  }
  return (
    <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
      <Section title="At a glance">
        <div className="grid grid-cols-2 gap-2.5">
          {tiles.map(({ id, Tile }) => (
            <Tile key={id} glance={glance} />
          ))}
        </div>
      </Section>
      <div>
        <Section title="Coming up">
          <Box>
            <ComingUp rows={comingIn(days, snapshot)} />
          </Box>
        </Section>
        {addedToday.length > 0 && (
          <Section title="Added today">
            <Box>
              {addedToday.map(({ id, area, title, tone, amount }) => (
                <ListRow
                  key={id}
                  isSlim
                  lead={<AreaDot area={area} />}
                  title={title}
                  value={<Amount value={amount} tone={tone} />}
                  href="/money/entries"
                />
              ))}
            </Box>
          </Section>
        )}
      </div>
    </div>
  )
}

function ComingUp({ rows }: { rows: readonly ComingRow[] }) {
  if (rows.length === 0)
    return (
      <ListRow
        title="Nothing planned in the next 30 days"
        note="Add your salary, rent and other bills"
        href="/money/bills"
      />
    )
  return <ShowMore items={rows}>{(row) => <Coming row={row} />}</ShowMore>
}

/** Something that will happen. Where it is changed is the page of all that repeats. */
function Coming({ row: { date, name, amount, tone, waits } }: { row: ComingRow }) {
  return (
    <ListRow
      lead={<RowDay date={date} />}
      title={name}
      {...(waits !== null && { note: dueWords[waits].waits })}
      value={<Amount value={amount} tone={tone} sign={tone === "moved" ? "auto" : "always"} />}
      href="/money/bills"
    />
  )
}
