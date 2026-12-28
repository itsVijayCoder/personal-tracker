import type { ReactNode } from "react"
import type { Paise } from "@/shared/money"
import { Amount } from "./amount"

interface ChartTable {
  /** The name of the first column, and of one for each amount. */
  columns: readonly string[]
  /** An amount is null where nobody knows it. */
  rows: readonly { name: string; values: readonly (Paise | null)[] }[]
}

interface ChartFrameProps {
  title: string
  table: ChartTable
  /** The drawing, which says nothing to a screen reader by itself. */
  children: ReactNode
}

/** A chart with everything it shows in a table, for who cannot see the drawing. */
export function ChartFrame({ title, table, children }: ChartFrameProps) {
  const { columns, rows } = table
  return (
    <div className="relative">
      {children}
      {/* A table of its own grows with its words, also when it is made small. */}
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, values }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {values.map((value, at) => (
                  <td key={columns[at + 1]}>
                    {value === null ? "Not known" : <Amount value={value} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
