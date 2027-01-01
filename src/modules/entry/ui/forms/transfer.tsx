"use client"

import { ChipRow } from "@/components/patterns/chip-row"
import { Icon, type IconName } from "@/components/patterns/icon"
import { opens } from "@/components/patterns/panel-chips"
import { TransferSides } from "@/components/patterns/transfer-sides"
import { dayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import type { MoneyLists } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { repeatName } from "@/modules/timeline/ui"
import { goalsFor, mayPlan, type Shortcut, shortcutsIn } from "../../domain"
import { mayComeBack, nameOfBack } from "./back-on"
import { nameOfGoal } from "./goal-choice"
import { Held } from "./held"
import type { PanelState } from "./panels"
import type { PartProps } from "./part"

function sideOf(id: string | null, { accounts, people, types }: MoneyLists, isOld: boolean) {
  const account = accounts.find((one) => one.id === id)
  if (account !== undefined) {
    const { name, typeId, colour } = account
    const icon: IconName = types.find((type) => type.id === typeId)?.icon ?? "wallet"
    return { name, icon, colour, note: <Held of={account} isOld={isOld} /> }
  }
  const person = people.find((one) => one.id === id)
  if (person === undefined) return null
  return { name: person.name, icon: "person", note: <Held of={person} isOld={isOld} /> } as const
}

const icons: Record<Shortcut["kind"], IconName> = {
  pay: "card",
  cash: "cash",
  save: "savings",
  lend: "person",
}

/** Where a transfer goes, in the place of the categories, and those that are made often. */
export function Transfer({
  draft,
  lists,
  snapshot,
  change,
  isOld,
  panel: { open, setOpen, space },
}: PartProps & { snapshot: MoneySnapshot; isOld: boolean; panel: PanelState }) {
  const { today } = snapshot
  const { accountId, toAccountId, date, repeat } = draft
  const shortcuts = shortcutsIn(lists, snapshot)
  const pill = (
    id: "when" | "more" | "back" | "goal",
    label: string,
    about: { icon: IconName; value: string },
  ) => (
    <Button
      variant="secondary"
      size="pill"
      {...opens(id, { space, open: open?.id ?? null })}
      aria-label={`${label} ${about.value}`}
      onClick={() => {
        setOpen(open?.id === id ? null : { id })
      }}
      className="text-sm whitespace-nowrap aria-expanded:bg-primary aria-expanded:text-primary-foreground pair:hidden"
    >
      <Icon name={about.icon} />
      {about.value === "No" ? label : about.value}
    </Button>
  )
  return (
    <div className="contents pair:col-start-1 pair:row-span-5 pair:row-start-1 pair:flex pair:flex-col pair:gap-2.5 pair:pb-6">
      <div className="min-h-32 flex-[1_0_auto] pair:min-h-62.5">
        <TransferSides
          from={sideOf(accountId, lists, isOld)}
          to={sideOf(toAccountId, lists, isOld)}
          open={open?.id ?? null}
          space={space}
          onOpen={(side) => {
            setOpen(open?.id === side ? null : { id: side })
          }}
          onSwap={() => {
            change({ do: "swap" })
          }}
        />
      </div>
      <ChipRow
        label="Shortcuts"
        chips={shortcuts.map(({ id, kind, label }) => ({ id, name: label, icon: icons[kind] }))}
        onPress={(id) => {
          const shortcut = shortcuts.find((one) => one.id === id)
          if (shortcut === undefined) return
          change({ do: "shortcut", shortcut })
          setOpen(shortcut.kind === "lend" ? { id: "to", atPeople: true } : null)
        }}
        first={
          // A phone has no other room for these. A computer has a chip for each.
          <>
            {pill("when", "When", { icon: "calendar", value: dayText(date, today) })}
            {mayPlan(draft) &&
              pill("more", "Repeat", {
                icon: "subscription",
                value: repeat === null ? "No" : repeatName(repeat),
              })}
            {mayComeBack(draft, lists, today) !== null &&
              pill("back", "Paid back", { icon: "back", value: nameOfBack(draft, today) })}
            {goalsFor(draft, lists).length > 0 &&
              pill("goal", "Goal", { icon: "flag", value: nameOfGoal(draft, lists) })}
          </>
        }
      />
    </div>
  )
}
