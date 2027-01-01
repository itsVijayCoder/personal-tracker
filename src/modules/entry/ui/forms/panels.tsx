"use client"

import type { ComponentProps, ReactNode } from "react"
import { usePreferences } from "@/components/preferences/preferences"
import { AccountPicker } from "@/components/patterns/account-picker"
import { AddInPlace } from "@/components/patterns/add-name"
import { ChipRow } from "@/components/patterns/chip-row"
import { DayPicker } from "@/components/patterns/day-picker"
import { Icon } from "@/components/patterns/icon"
import { Keypad } from "@/components/patterns/keypad"
import { PanelChips } from "@/components/patterns/panel-chips"
import { SettingRow } from "@/components/patterns/setting-row"
import { useSheet } from "@/components/patterns/use-sheet"
import { shortDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import type { EntryKind, ListedAccount } from "@/modules/money/domain"
import { AccountSheet } from "@/modules/money/ui"
import { lastDayAhead } from "@/modules/timeline/domain"
import { repeatName } from "@/modules/timeline/ui"
import type { DateKey } from "@/shared/date"
import { choicesFor, goalsFor, mayPay, mayPlan } from "../../domain"
import { BackOn, mayComeBack, nameOfBack } from "./back-on"
import { GoalChoice, nameOfGoal } from "./goal-choice"
import { Held } from "./held"
import type { PartProps } from "./part"
import { RepeatChoice } from "./repeat"
import { useAddPerson } from "./use-add-person"

type PanelId = "account" | "from" | "to" | "when" | "more" | "back" | "goal"
interface OpenPanel {
  id: PanelId
  /** The list of accounts opens at the people below it. */
  atPeople?: boolean
}
export interface PanelState {
  open: OpenPanel | null
  setOpen: (open: OpenPanel | null) => void
  /** The id of the space in which they open. */
  space: string
  /** What stands in the field for the day while it is none that can be picked. */
  day: Pick<ComponentProps<typeof DayPicker>, "typed" | "onType">
  /** The same in the field for the day on which it is paid back. */
  back: Pick<ComponentProps<typeof DayPicker>, "typed" | "onType">
}

/** What is chosen in the space of the keypad. */
export function Panels({
  draft,
  lists,
  today,
  isOld,
  change,
  panel: { open, setOpen, space, day, back },
  children,
}: PartProps & { today: DateKey; isOld: boolean; panel: PanelState; children?: ReactNode }) {
  const sheet = useSheet<ListedAccount | null>()
  const { hidden } = usePreferences()
  const { mode, date, payer, filled, repeat } = draft
  const isPlannable = mayPlan(draft)
  const isMove = mode === "move"
  const goals = goalsFor(draft, lists)
  const way = mayComeBack(draft, lists, today)

  const accountPanel = (id: "account" | "from" | "to", label: string, width: number) => {
    const side = id === "to" ? "to" : "from"
    const value = side === "to" ? draft.toAccountId : draft.accountId
    const { accounts, people } = choicesFor(side, draft, lists)
    return {
      id,
      label,
      value: [...accounts, ...people].find((one) => one.id === value)?.name ?? "Choose",
      width,
      ...(isMove && { opensElsewhere: "everywhere" as const }),
      content: (close: () => void) => (
        <Sides
          label={label}
          {...{ accounts, people, value, lists, isOld }}
          hasPeople={isMove}
          atPeople={open?.atPeople === true}
          onPick={(picked) => {
            change({ do: side === "to" ? "to" : "account", accountId: picked })
            close()
          }}
          onNew={() => {
            sheet.show(null)
          }}
        />
      ),
    }
  }
  const payingBack = lists.people.find(({ id }) => id === payer?.personId)
  const more = [
    ...(repeat === null ? [] : [repeatName(repeat)]),
    ...(payer === null ? [] : [payingBack ? `${payingBack.name} pays back` : "Choose who"]),
  ]

  return (
    <>
      <PanelChips
        id={space}
        open={open?.id ?? null}
        onOpen={(id) => {
          setOpen(id === null ? null : { id })
        }}
        rest={
          <Keypad
            onKey={(key) => {
              setOpen(null)
              change({ do: "key", key, afresh: hidden && filled })
            }}
          />
        }
        panels={[
          ...(isMove
            ? [accountPanel("from", "From", 1), accountPanel("to", "To", 1)]
            : [accountPanel("account", labelOfAccount[mode], 1.1)]),
          {
            id: "when",
            label: "When",
            value: shortDayText(date, today),
            width: 0.85,
            ...(isMove && { opensElsewhere: "phone" as const }),
            content: (close: () => void) => (
              <DayPicker
                value={date}
                today={today}
                {...day}
                {...(isPlannable && {
                  ahead: {
                    until: lastDayAhead(today),
                    note: "A day ahead goes on your horizon instead.",
                    error: "Choose a day within the next ten years.",
                  },
                })}
                onPick={(date) => {
                  change({ do: "date", date })
                }}
                onDone={close}
              />
            ),
          },
          ...(isPlannable || mode === "out"
            ? [
                {
                  id: "more" as const,
                  label: [
                    ...(isPlannable ? ["Repeat"] : []),
                    ...(mode === "out" ? ["payback"] : []),
                  ]
                    .join(", ")
                    .replace(/^p/, "P"),
                  value: more.join(", ") || "No",
                  width: 1.3,
                  ...(isMove && { opensElsewhere: "phone" as const }),
                  content: () => (
                    <>
                      {isPlannable && <RepeatChoice {...{ draft, lists, change, today }} />}
                      {mode === "out" && <Payback {...{ draft, lists, change }} />}
                    </>
                  ),
                },
              ]
            : []),
          ...(way !== null
            ? [
                {
                  id: "back" as const,
                  label: "Paid back",
                  value: nameOfBack(draft, today),
                  width: 0.85,
                  ...(isMove && { opensElsewhere: "phone" as const }),
                  content: () => <BackOn {...{ draft, change, today, way }} {...back} />,
                },
              ]
            : []),
          ...(goals.length > 0
            ? [
                {
                  id: "goal" as const,
                  label: "Goal",
                  value: nameOfGoal(draft, lists),
                  width: 1,
                  ...(isMove && { opensElsewhere: "phone" as const }),
                  content: (close: () => void) => (
                    <GoalChoice
                      {...{ goals, isOld }}
                      isUnsure={lists.setAside.over > 0}
                      value={draft.goalId}
                      onPick={(goalId) => {
                        change({ do: "goal", goalId })
                        close()
                      }}
                    />
                  ),
                },
              ]
            : []),
        ]}
      >
        {children}
      </PanelChips>
      <AccountSheet
        sheet={sheet}
        onSaved={({ id, behaviour }) => {
          if (isMove) change({ do: open?.id === "to" ? "to" : "account", accountId: id })
          else if (mayPay(mode, { behaviour, closed: false })) {
            change({ do: "account", accountId: id })
          }
          setOpen(null)
        }}
      />
    </>
  )
}

const labelOfAccount: Record<Exclude<EntryKind, "move">, string> = {
  out: "Paid with",
  in: "Into",
  back: "Into",
}

interface SidesProps extends ReturnType<typeof choicesFor>, Pick<PartProps, "lists"> {
  label: string
  value: string | null
  onPick: (id: string) => void
  onNew: () => void
  isOld: boolean
  hasPeople: boolean
  atPeople: boolean
}

/** The accounts of one side, and for a transfer the people too. */
function Sides({
  label,
  accounts,
  people,
  value,
  lists,
  isOld,
  hasPeople,
  atPeople,
  onPick,
  onNew,
}: SidesProps) {
  const add = useAddPerson(lists, onPick)
  const iconOf = new Map(lists.types.map(({ id, icon }) => [id, icon]))
  return (
    <AccountPicker
      label={label}
      accounts={accounts.map((account) => ({
        id: account.id,
        name: account.name,
        icon: iconOf.get(account.typeId) ?? "wallet",
        colour: account.colour,
        note: <Held of={account} isOld={isOld} />,
      }))}
      {...(hasPeople && {
        people: {
          all: people.map((person) => ({
            id: person.id,
            name: person.name,
            note: <Held of={person} isOld={isOld} />,
          })),
          onAdd: add,
          isFirst: atPeople,
        },
      })}
      value={value}
      onPick={onPick}
      onNew={onNew}
    />
  )
}

/** Whether somebody pays an expense back, and who. */
function Payback({ draft: { payer }, lists, change }: PartProps) {
  const choose = (personId: string | null) => {
    change({ do: "payer", payer: { personId } })
  }
  const add = useAddPerson(lists, choose)
  return (
    <>
      <SettingRow
        title="Someone will pay me back"
        note="Keeps it out of your spending"
        control={
          <Switch
            checked={payer !== null}
            onCheckedChange={(isOn) => {
              change({ do: "payer", payer: isOn ? { personId: null } : null })
            }}
          />
        }
      />
      {payer && (
        <ChipRow
          label="Who pays it back"
          chips={lists.people.map(({ id, name }) => ({ id, name }))}
          value={payer.personId}
          onPress={choose}
        >
          <AddInPlace field="Their name" onAdd={add}>
            {(start) => (
              <Button
                variant="secondary"
                size="pill"
                className="text-sm whitespace-nowrap"
                onClick={start}
              >
                <Icon name="plus" />
                New
              </Button>
            )}
          </AddInPlace>
        </ChipRow>
      )}
    </>
  )
}
