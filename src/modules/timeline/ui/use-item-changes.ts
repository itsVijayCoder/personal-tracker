"use client"

import { useNotice } from "@/client/stores/notice"
import { useChange } from "@/client/use-change"
import { dateText } from "@/components/text/day"
import type { EntryInput } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import {
  type ItemDetails,
  type MoneySnapshot,
  type Repeating,
  timelineContracts,
  usesIn,
} from "../domain"
import { timesText } from "./words"

/** What a change does to the figures is worked out by the server, and read again with its answer. */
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
    // A new price can make another item of it. Only what stays on this one is shown at once.
    update: (cached, { id, tracksUse }) => {
      cached.update(timelineContracts.moneySnapshot, {}, (snapshot) =>
        withDetails(snapshot, id, ({ version }) => ({ tracksUse, version: version + 1 })),
      )
    },
    message: (_, { version, name }) => `${name.trim()} ${version === 0 ? "added" : "saved"}`,
  }).mutate

/** Ends what goes on. A subscription ends in this app only, so it says where else to go. */
export function useEndItem({ item, details, next }: Repeating, today: DateKey) {
  const { id, name, label } = item
  const { version, cancelUrl } = details
  const isDue = next.due <= today
  const { mutate } = useChange(timelineContracts.endItem, {
    update,
    message: ({ deleted }) =>
      label === "subscription"
        ? `${name} ended here. Cancel it with the provider too`
        : deleted
          ? `${name} deleted`
          : `${name} ended${isDue ? ". What is due already stays" : ""}`,
  })
  return () => {
    const link = cancelUrl === null ? undefined : { label: "Open cancel page", href: cancelUrl }
    mutate(
      { id, version },
      {
        stored: (notice) => {
          useNotice.setState({ notice: { ...notice, ...(link && { link }) } })
        },
      },
    )
  }
}

const came = { out: "is paid", in: "came in", move: "is done" } as const

/** Says what became of a date that has come: paid today, at its price, or skipped. */
export function useSettleItem({ next: { item, due } }: Repeating, today: DateKey) {
  const { id: itemId, name, entryKind: kind } = item
  const { mutate } = useChange(timelineContracts.settle, {
    update,
    message: (_, { result }) =>
      result === "paid" ? `${name} ${came[kind]}` : `${name} skipped for ${dateText(due, today)}`,
  })
  return {
    skip: () => {
      mutate({ itemId, date: due, result: "skipped" })
    },
    /** With an entry of today. On the day it was due, a check since then would not know of it. */
    pay: () => {
      const { accountId, toAccountId, amount, categoryId } = item
      const entry: EntryInput = {
        ...{ id: newId(), version: 0, kind, accountId, toAccountId, amount, categoryId },
        ...{ date: today, note: name, beforeCheck: false, toBeforeCheck: false },
      }
      mutate({ itemId, date: due, result: "paid", entry })
    },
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
