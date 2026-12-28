"use client"

import { backToToday, useHomeView } from "@/client/stores/home"
import { Amount } from "@/components/patterns/amount"
import { AreaDot } from "@/components/patterns/area-dot"
import { Box } from "@/components/patterns/box"
import { GlanceTiles } from "@/components/patterns/glance-tile"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { wholeDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { Decisions } from "@/modules/decisions/ui"
import type { DateKey } from "@/shared/date"
import { type ComingRow, comingIn, type DayProjection, type Home, project } from "../domain"
import { tiles } from "./tiles"
import { dueWords } from "./words"

/** Below the horizon. The days are worked out here, once for all that a finger may choose. */
export function HomeLists({ home }: { home: Home | null }) {
  if (home === null) return <RowsLoading />
  return <Lists home={home} days={project(home.snapshot)} />
}

/** At rest what there is, on a chosen day only what that day holds. */
function Lists({ home, days }: { home: Home; days: readonly DayProjection[] }) {
  const day = useHomeView((view) => view.day)
  const { snapshot, glance, addedToday } = home
  const chosen = day === 0 ? undefined : days[day]
  return (
    <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
      {/* On a phone there is only room for what the day holds. */}
      <div className={chosen === undefined ? "min-w-0" : "min-w-0 max-wide:hidden"}>
        <Decisions home={home} />
      </div>
      {chosen === undefined ? (
        <div className="min-w-0">
          <Section title="At a glance">
            <GlanceTiles>
              {tiles.map(({ id, Tile }) => (
                <Tile key={id} glance={glance} />
              ))}
            </GlanceTiles>
          </Section>
          <Section title="Coming up">
            <Box>
              <ComingUp rows={comingIn(days, snapshot)} />
            </Box>
          </Section>
          <AddedToday rows={addedToday} />
        </div>
      ) : (
        <OnDay date={chosen.date} rows={comingIn([chosen], snapshot)} />
      )}
    </div>
  )
}

function OnDay({ date, rows }: { date: DateKey; rows: readonly ComingRow[] }) {
  return (
    <Section
      title={wholeDayText(date)}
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
  )
}

function AddedToday({ rows }: { rows: Home["addedToday"] }) {
  if (rows.length === 0) return null
  return (
    <Section title="Added today">
      <Box>
        {rows.map(({ id, area, title, tone, amount }) => (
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
