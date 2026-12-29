import { isWholeMonth, type MonthView } from "../domain"

/**
 * What follows a figure of a month that was not seen from its first day. A salary, an expense or a
 * refund can be missing, so the figure is neither the least nor the most, and it is not of the days
 * since somebody began either, as older entries can be added.
 */
export const asAdded = (month: MonthView["month"], since: MonthView["trackingSince"]): string =>
  isWholeMonth(month, since) ? "" : ", by what you added here"
