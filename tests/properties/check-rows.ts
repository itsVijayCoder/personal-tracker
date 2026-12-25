import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { safeToSpend, type SafeToSpend } from "@/modules/timeline/domain"
import { today } from "../fixtures/timeline"
import { aWorld, counted, type World } from "./money-world"
import type { Row, Seen } from "./safe-to-spend-rows"

/** 2,000 while working. The gate asks for 60,000. */
export const cases = Number(process.env.PROPERTY_CASES ?? 2000)
/** Each case is a whole household, twice. */
export const time = { timeout: 10_000 + cases * 5 }

/** The smallest part of the cases that a kind has to have. */
const rare = 0.02

function seenIn({ need, planned, subject, snapshot }: World, found: SafeToSpend): Seen[] {
  const balance = snapshot.accounts.find(({ account }) => account.id === subject.id)?.balance ?? 0
  const kinds: Record<Seen, boolean> = {
    "nothing planned": planned === 0,
    "planned below the need": planned > 0 && planned < need,
    "planned as much as the need": planned > 0 && planned === need,
    "planned above the need": planned > need,
    "card paid from an account that counts": counted.some((id) => id === subject.card.paidFromId),
    "card paid from another account": !counted.some((id) => id === subject.card.paidFromId),
    "card in credit": balance > 0,
    "until payday": found.window.covers === "until-payday",
    "salary late": found.window.covers === "late-income",
    "no payday": found.window.covers === "no-payday",
    short: found.raw < 0,
    "lowest later than today": found.lowest.date > today,
  }
  return (Object.keys(kinds) as Seen[]).filter((kind) => kinds[kind])
}

/** Tries each row, and refuses a row that was hardly tried in one of the ways it names. */
export function checkRows(rows: readonly Row[]) {
  describe.each(rows)("raw $name", ({ modes, reaches, change }) => {
    it.for(modes)("%s", time, async (mode, { annotate }) => {
      const seen = new Map<Seen, number>()
      let tried = 0
      await fc.assert(
        fc.property(aWorld(mode), ({ world, draw }) => {
          const outcome = change(world, draw)
          fc.pre(outcome !== null)
          const before = safeToSpend(world.snapshot)
          expect(safeToSpend(outcome.after).raw - before.raw).toBe(outcome.by)
          tried++
          for (const kind of seenIn(world, before)) seen.set(kind, (seen.get(kind) ?? 0) + 1)
        }),
        { numRuns: cases },
      )
      await annotate(`${tried} tried: ${JSON.stringify(Object.fromEntries(seen))}`)
      expect(tried).toBe(cases)
      expect(reaches.filter((kind) => (seen.get(kind) ?? 0) < rare * cases)).toEqual([])
    })
  })
}
