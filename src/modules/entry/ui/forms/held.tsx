import type { ListedAccount, ListedPerson } from "@/modules/money/domain"
import { Balance, OpenWith } from "@/modules/money/ui"

interface HeldProps {
  of: ListedAccount | ListedPerson
  /** The lists could not be read again, so nobody knows what is there now. */
  isOld: boolean
}

/** What an account holds, or what is open with somebody, beside the name. */
export function Held({ of, isOld }: HeldProps) {
  if (isOld) return "not known now"
  return of.holder === "person" ? <OpenWith person={of} /> : <Balance account={of} quiet />
}
