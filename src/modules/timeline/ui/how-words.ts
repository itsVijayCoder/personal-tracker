import { dateText } from "@/components/text/day"
import type { Paise } from "@/shared/money"
import { type MoneySnapshot, onDay, type SafeToSpend, shortfallWhen, type SumLine } from "../domain"
import { lateIncomeName } from "./home-words"

interface About {
  snapshot: MoneySnapshot
  safe: SafeToSpend
  write: (amount: Paise) => string
}

/** One line of the sum, as somebody reads it. */
export interface HowRow {
  id: string
  title: string
  note?: string
  /** What makes the figure smaller is below zero. */
  amount: Paise
}

type CardLine = Extract<SumLine, { of: "card" }>

/** A card has its own line, also when it takes nothing, or it would seem to be forgotten. */
function cardRow(
  { cardId, note, amount, elsewhere }: CardLine,
  { snapshot, safe, write }: About,
): HowRow {
  const nameOf = (id: string) =>
    snapshot.accounts.find(({ account }) => account.id === id)?.account.name ?? ""
  const state = snapshot.accounts.find(({ account }) => account.id === cardId)
  const name = nameOf(cardId)
  const row = { id: cardId, amount }
  const [owed, taken] = [0 - (state?.balance ?? 0) - (elsewhere?.amount ?? 0), 0 - amount]
  const withOther = (words?: string) => {
    if (elsewhere === undefined) return words === undefined ? {} : { note: words }
    const payer = nameOf(elsewhere.accountId)
    const other = `${payer} pays ${write(elsewhere.amount)} more, which is not part of this`
    return { note: words === undefined ? other : `${words}. ${other}` }
  }
  if (note === "planned") return { ...row, title: `Planned payment to ${name}` }
  if (note === "not-counted") {
    const account = state?.account
    const payer = account?.holder === "me" ? nameOf(account.card?.paidFromId ?? "") : ""
    return { ...row, title: name, note: `${payer} pays it, which is not part of this` }
  }
  if (note === "due") {
    const left = owed - taken
    return {
      ...{ ...row, title: `Bill of ${name}` },
      ...withOther(left > 0 ? `${write(left)} is left for your next salary` : undefined),
    }
  }
  const coming = taken - owed
  const until = safe.window.covers === "until-payday" ? "before payday" : "in these days"
  return {
    ...{ ...row, title: `Owed on ${name}` },
    ...withOther(
      coming > 0 && owed >= 0
        ? `${write(owed)} now, ${write(coming)} planned for it ${until}`
        : undefined,
    ),
  }
}

function rowOf(line: SumLine, about: About): HowRow {
  const { snapshot, safe } = about
  const { today, accounts } = snapshot
  const { amount } = line
  const upTo = safe.lowest.date === today ? "today" : `up to ${dateText(safe.lowest.date, today)}`
  if ("cardId" in line) return cardRow(line, about)
  switch (line.of) {
    case "account": {
      const { accountId: id } = line
      const title = accounts.find(({ account }) => account.id === id)?.account.name ?? ""
      return { id, title, amount }
    }
    case "income":
      return { id: line.of, title: `Coming in ${upTo}`, amount }
    case "bills":
      return { id: line.of, title: `Bills ${upTo}`, amount }
    case "cushion":
      return { id: line.of, title: "Your cushion", amount }
    case "short-by":
      return {
        ...{ id: line.of, amount },
        title: `Missing ${safe.short === null ? "" : shortfallWhen(safe.short, today)}`,
      }
  }
}

function lastsUntil({ snapshot, safe: { window } }: About): string {
  const { today, mainIncome } = snapshot
  if (window.covers === "until-payday" && mainIncome?.payday)
    return `Until payday ${onDay(mainIncome.payday, today)}.`
  const days = `For the next ${window.days} days`
  return window.covers === "late-income"
    ? `${days}, as ${lateIncomeName(snapshot)} is not in yet.`
    : `${days}.`
}

/** The sum behind safe to spend, line by line. The rows always add up to the figure. */
export function howInWords(about: About) {
  const { safe, snapshot } = about
  const rows = safe.lines
    .filter(({ of, amount }) => of !== "cushion" || amount !== 0)
    .map((line) => rowOf(line, about))
  const note =
    snapshot.settings.cardsPaidFrom === "now"
      ? "Card spending counts straight away, even though the bills come later."
      : "Card bills due after payday are left for your next salary."
  return { about: lastsUntil(about), rows, ...(safe.setAside.length > 0 && { note }) }
}
