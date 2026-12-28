import { type MoneySnapshot, onDay } from "@/modules/timeline/domain"
import { type DateKey, daysBetween } from "@/shared/date"

/** "on 8 Jan", "today", "yesterday", "4 days ago" */
export function when(date: DateKey, today: DateKey): string {
  const days = daysBetween(date, today)
  if (days <= 0) return onDay(date, today)
  return days === 1 ? "yesterday" : `${String(days)} days ago`
}

export const accountName = ({ accounts }: MoneySnapshot, id: string | null): string =>
  accounts.find(({ account }) => account.id === id)?.account.name ?? "your account"
