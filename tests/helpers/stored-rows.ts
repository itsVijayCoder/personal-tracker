import type { World } from "../memory/world"

/**
 * What the tables of money hold, for comparing two ways to the same end. Ids and versions tell only how
 * often something was stored, and so does the moment at which an entry was. A row that another one
 * points to is named by what it says.
 */
export async function storedRows({ rows }: Pick<World, "rows">) {
  const said = (row: object, names: Readonly<Record<string, unknown>> = {}) => {
    const untold = { id: 0, version: 0, updatedAt: 0, clientId: 0, enteredAt: 0 }
    // A row in memory keeps the order in which it was made, one of the database that of its table.
    const all = Object.entries({ ...row, ...untold, ...names })
    return JSON.stringify(Object.fromEntries(all.sort(([a], [b]) => (a < b ? -1 : 1))))
  }
  const nameIn = (all: readonly { id: string }[], id: string | null) => {
    const row = all.find((one) => one.id === id)
    return row === undefined ? id : said(row)
  }
  const items = await rows("items")
  const entries = (await rows("transactions")).map((row) => ({
    ...row,
    personSince: row.personSince === null ? null : "known",
    itemId: nameIn(items, row.itemId),
  }))
  const paid = ({ transactionId }: { transactionId: string | null }) => ({
    transactionId: nameIn(entries, transactionId),
  })
  const settlements = (await rows("settlements")).map((row) =>
    said(row, { ...paid(row), itemId: nameIn(items, row.itemId) }),
  )
  const statements = (await rows("cardStatements")).map((row) => said(row, paid(row)))
  const others = [
    ...[...(await rows("accounts")), ...(await rows("balanceChecks")), ...(await rows("goals"))],
    ...[...items, ...entries, ...(await rows("goalCorrections"))],
  ].map((row) => said(row))
  return [...settlements, ...statements, ...others].toSorted()
}
