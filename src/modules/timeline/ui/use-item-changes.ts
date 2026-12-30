"use client"

import { useNotice } from "@/client/stores/notice"
import { type Asker, useChange } from "@/client/use-change"
import { dateText } from "@/components/text/day"
import { moneyContracts } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import {
  cancelledText,
  cancelPage,
  type ItemDetails,
  type MoneySnapshot,
  type Repeating,
  type SettleInput,
  timelineContracts,
  usesIn,
} from "../domain"
import { timesText } from "./words"

/**
 * What a change does is worked out by the server, and read again with its answer. Until then an item
 * keeps the version that its facts are of, so a second change that was made from them is refused.
 */
const update = () => undefined

const withDetails = (
  snapshot: MoneySnapshot,
  id: string,
  change: (before: ItemDetails) => Partial<ItemDetails>,
): MoneySnapshot => {
  const before = snapshot.details[id]
  if (before === undefined) return snapshot
  return {
    ...snapshot,
    details: { ...snapshot.details, [id]: { ...before, ...change(before) } },
  }
}

export const useSaveItem = () =>
  useChange(timelineContracts.saveItem, {
    update,
    message: (_, { version, name }) => `${name.trim()} ${version === 0 ? "added" : "saved"}`,
  }).mutate

/** Ends what goes on. */
export function useEndItem({ item, details, next }: Repeating, today: DateKey) {
  const { id, name, label } = item
  const { version } = details
  const isDue = next.due <= today
  const { mutate } = useChange(timelineContracts.endItem, {
    update,
    message: ({ deleted }) =>
      label === "subscription"
        ? cancelledText({ item, next }, today)
        : deleted
          ? `${name} deleted`
          : `${name} ended${isDue && item.since === null ? ". What is due already stays" : ""}`,
  })
  return () => {
    mutate(
      { id, version },
      {
        stored: (notice) => {
          useNotice.setState({ notice: { ...notice, ...cancelPage(details) } })
        },
      },
    )
  }
}

const came = { out: "is paid", in: "came in", move: "is done" } as const

/**
 * Says what became of a date that has come: paid today, at its price, or skipped. What pays somebody
 * back is an entry like any other, and is over once it is skipped.
 */
export function useSettleItem(
  { next: { item, due }, details: { version } }: Repeating,
  today: DateKey,
) {
  const { id, name, since, entryKind } = item
  const done = `${name} ${came[entryKind]}`
  const { mutate: settle } = useChange(timelineContracts.settle, {
    update,
    message: (_, { result }) =>
      result === "paid" ? done : `${name} skipped for ${dateText(due, today)}`,
  })
  const { mutate: payBack } = useChange(moneyContracts.saveEntry, { update, message: () => done })
  const { mutate: end } = useChange(timelineContracts.endItem, {
    update,
    message: () => `${name} skipped`,
  })
  if (since === null) return settle
  return ({ entry }: SettleInput, asker?: Asker) => {
    if (entry === undefined) end({ id, version }, asker)
    else payBack({ ...entry, fills: id }, asker)
  }
}

export function useLogUse({ item, details }: Repeating, today: DateKey) {
  const { mutate } = useChange(timelineContracts.logUse, {
    update: (cached, { count }) => {
      cached.update(timelineContracts.moneySnapshot, {}, (snapshot) =>
        withDetails(snapshot, item.id, ({ uses }) => {
          const { weekOf, version } = usesIn(uses, today)
          const others = uses.filter((week) => week.weekOf !== weekOf)
          return { uses: [{ weekOf, count, version: version + 1 }, ...others] }
        }),
      )
    },
    message: (_, { count }) => `${item.name} used ${timesText(count)} this week`,
  })
  return () => {
    const { weekOf, count, version } = usesIn(details.uses, today)
    mutate({ itemId: item.id, weekOf, count: count + 1, version })
  }
}
