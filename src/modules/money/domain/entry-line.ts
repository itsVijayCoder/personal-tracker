import { behaviourOf } from "./behaviours"
import type { Entry } from "./entry"
import type { ListIcon } from "./icons"
import type { OwnAccount, Person } from "./account"
import type { AccountType, Category } from "./stored"
import { nameKey } from "./name"
import { transferName } from "./transfer-name"

/** What a list says about an entry, apart from its amount. */
export interface EntryLine {
  icon: ListIcon | "person" | "subscription"
  title: string
  /** What the title does not say already. */
  about: readonly string[]
  /** Whether the money comes in, goes out, or stays the owner's. */
  tone: "in" | "out" | "moved"
}

type Own = OwnAccount & { typeId: string | null }
type Side = Own | Person
/** As much of the lists as the names of entries need. */
export interface NamedLists {
  accounts: readonly Own[]
  people: readonly Person[]
  categories: readonly Pick<Category, "id" | "name" | "parentId" | "icon">[]
  types: readonly Pick<AccountType, "id" | "icon">[]
}

/** The side that says most about a transfer, by what it does and never by its name. */
function iconOf(from: Side, to: Side, { types }: NamedLists): EntryLine["icon"] {
  if (from.holder === "person" || to.holder === "person") return "person"
  const isFromSavings = behaviourOf(from.behaviour).namedAsSource
  const isPayment = behaviourOf(to.behaviour).paymentName !== null
  const { typeId } = isFromSavings && !isPayment ? from : to
  return types.find(({ id }) => id === typeId)?.icon ?? "other"
}

function ofTransfer(entry: Entry, lists: NamedLists): Omit<EntryLine, "tone"> & { isIn: boolean } {
  const sideOf = (id: string | null) =>
    [...lists.accounts, ...lists.people].find((one) => one.id === id)
  const [from, to] = [sideOf(entry.accountId), sideOf(entry.toAccountId)]
  if (from === undefined || to === undefined)
    return { icon: "other", title: entry.note || "Transfer", about: [], isIn: false }
  const name = transferName(from, to)
  return {
    icon: iconOf(from, to, lists),
    title: entry.note || name,
    about: [...(entry.note === "" ? [] : [name]), `${from.name} to ${to.name}`],
    isIn: from.holder === "person",
  }
}

export function lineOf(entry: Entry, lists: NamedLists): EntryLine {
  const { kind, note, categoryId, accountId } = entry
  if (kind === "move") {
    const { isIn, ...line } = ofTransfer(entry, lists)
    return { ...line, tone: isIn ? "in" : "moved" }
  }
  const category = lists.categories.find(({ id }) => id === categoryId)
  const main = lists.categories.find(({ id }) => id === category?.parentId) ?? category
  const account = [...lists.accounts, ...lists.people].find(({ id }) => id === accountId)
  const names = [main?.name, category?.name].flatMap((name) => name ?? [])
  const title = note || (kind === "back" ? "Refund" : (names.at(-1) ?? "Entry"))
  const said = [...(kind === "back" ? ["Refund"] : []), ...names, account?.name ?? ""]
  return {
    icon: kind === "back" ? "subscription" : (main?.icon ?? "other"),
    title,
    about: [...new Set(said)].filter(
      (one) => nameKey(one) !== "" && nameKey(one) !== nameKey(title),
    ),
    tone: kind === "out" ? "out" : "in",
  }
}
