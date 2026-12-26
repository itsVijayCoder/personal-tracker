"use client"

import { Box } from "@/components/patterns/box"
import { SettingRow } from "@/components/patterns/setting-row"
import { type MoneyLists, shownCategories } from "../domain"
import { useLists } from "./use-lists"

const pages: { title: string; href: string; count: (lists: MoneyLists) => number }[] = [
  {
    title: "Accounts and cards",
    href: "/settings/accounts",
    count: ({ accounts }) => accounts.filter(({ closed }) => !closed).length,
  },
  { title: "Account types", href: "/settings/types", count: ({ types }) => types.length },
  {
    title: "Categories",
    href: "/settings/categories",
    count: ({ categories }) => shownCategories(categories).length,
  },
]

/** What Settings has about money. Without an answer the rows lead on, and say no number. */
export function MoneyRows() {
  const lists = useLists()
  return (
    <Box>
      {pages.map(({ title, href, count }) => (
        <SettingRow
          key={href}
          title={title}
          href={href}
          value={lists.is === "there" ? count(lists.data) : undefined}
        />
      ))}
    </Box>
  )
}
