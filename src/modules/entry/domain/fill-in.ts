import { entryFrom, type MoneyLists } from "@/modules/money/domain"
import { filledIn, knownFrom, type MoneySnapshot } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { billsOn, toPay } from "./bill-offers"
import { type CardDebt, type Draft, isAsExpected, isPlanned, openPaid, toEntry } from "./draft"
import { emptyKeypad, keypadOf } from "./keypad"
import { askedOf } from "./offers"

interface Figures {
  lists: Pick<MoneyLists, "accounts">
  snapshot: MoneySnapshot
}

/** What the server will work out for it. Null for an amount that somebody typed. */
function amountFor(draft: Draft, snapshot: MoneySnapshot): Paise | null {
  const { accountId, openedFor } = draft
  const debt = openPaid(draft)
  // Planned for another day, a payment of a loan is not that of the date.
  const isOfDate = isAsExpected(draft) && (debt === null || !isPlanned(draft, snapshot.today))
  const dated = isOfDate ? openedFor : null
  const fills = dated?.itemId ?? debt?.openId
  if (fills === undefined || accountId === null) return null
  const entry = entryFrom(toEntry({ ...draft, keypad: keypadOf(1) }), null, knownFrom(snapshot))
  const about = { fills, due: dated?.due }
  const amount = filledIn(snapshot, entry, about)
  // With it, the screen can say which payment the entry takes the place of.
  const tried = { ...draft, keypad: keypadOf(amount || 1), filled: true }
  const { match, offers } = askedOf(tried, snapshot)
  // Where the loan can take nothing more, it can only be what the app took as paid.
  const asked = match ?? (amount ? null : offers.find(({ answer }) => answer === null)?.match)
  const [instead] = asked?.replaces ?? []
  return instead === undefined ? amount : filledIn(snapshot, entry, { ...about, instead })
}

function debtOf({ cardId, statementDate }: CardDebt, { lists, snapshot }: Figures): Paise {
  if (statementDate !== null) {
    const bill = billsOn(snapshot, cardId).find((one) => one.statementDate === statementDate)
    return bill === undefined ? 0 : toPay(bill)
  }
  return 0 - (lists.accounts.find(({ id }) => id === cardId)?.balance ?? 0)
}

/**
 * Fills in what is owed now, where the amount stands for that. Gets no figures while they may have
 * changed since they were read, and then there is no amount for a debt.
 */
export function withDebt(draft: Draft, figures: Figures | null): Draft {
  const { paysOff } = draft
  if (openPaid(draft)?.stays === true) return draft
  const amount =
    figures === null
      ? 0
      : paysOff !== null && "cardId" in paysOff
        ? debtOf(paysOff, figures)
        : (amountFor(draft, figures.snapshot) ?? 0)
  if (amount > 0) return { ...draft, keypad: keypadOf(amount), filled: true }
  return paysOff === null || isAsExpected(draft)
    ? draft
    : { ...draft, keypad: emptyKeypad, filled: false }
}
