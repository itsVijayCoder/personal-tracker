import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { type CopyPage, type OwnTable, rowsOnPage } from "../domain"
import type { ExportReader } from "./ports"

interface Asked {
  table: OwnTable
  after?: string | undefined
  revision?: number | undefined
}

const notAllowed = () => new AppError("needs_fresh", "Confirm with your fingerprint first.")

/**
 * A few rows of one table, for a copy that the browser puts together. The rows of one copy are all
 * from one state: the first page names it, and a page of another state is refused.
 */
export const makeGetExportPage =
  (ports: { exported: ExportReader }): UseCase<Asked, CopyPage> =>
  async ({ table, after, revision }, { grant, now }) => {
    if (grant?.kind !== "export") throw notAllowed()
    const page = await ports.exported.page(table, { after: after ?? "", grantId: grant.id, now })
    // It can have ended since the request was let in, as when the device was signed out elsewhere.
    if (!page.isAllowed) throw notAllowed()
    if (revision !== undefined && revision !== page.revision) {
      throw new AppError("conflict", "Something was changed while this was read.")
    }
    const { rows } = page
    const last = rows.at(-1)
    const isFull = rows.length === rowsOnPage
    return { revision: page.revision, rows, next: isFull && last !== undefined ? last.id : null }
  }
