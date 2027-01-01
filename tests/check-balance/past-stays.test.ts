import * as fc from "fast-check"
import { expect, it } from "vitest"
import { addDays } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { accountRow, checkRow, idOf, itemRow, startTypes, typeOf } from "../fixtures/lists"
import { openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"

/*
 * "What was added before stays" (spec 5, loan balance). For some years somebody borrows from a loan
 * and pays it, gives it new terms, ends its payment, closes it and shows it again. None of the last
 * four changes what it holds today, nor what it held at the end of a month before, and neither does
 * their Undo. The job has run by then or not.
 */

const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id })
const bank = idOf("Main bank")
const drawn = fc.record({
  owed: fc.constantFrom(0, 400_00, 9_000_00),
  steps: fc.array(
    fc.record({
      wait: fc.oneof(fc.nat(20), fc.nat(70), fc.integer({ min: 30, max: 230 })),
      runsJob: fc.boolean(),
      does: fc.constantFrom("pay", "borrow", "borrow", "terms", "terms", "terms", "close", "end"),
      amount: fc.constantFrom(1_00, 100_00, 4_000_00),
      /** It pays all of it, which lets it be closed. */
      clears: fc.boolean(),
      /** Typed so many days late. */
      late: fc.oneof(fc.constant(0), fc.nat(40)),
      rateBps: fc.constantFrom(null, 0, 1_200, 2_400),
      paymentDay: fc.constantFrom(1, 5, 20, 28),
      payment: fc.constantFrom(500_00, 900_00),
      undoes: fc.boolean(),
    }),
    { minLength: 8, maxLength: 18 },
  ),
})

it("new terms of a loan never move what it held before", time, async () => {
  const seen = new Map<string, number>()
  await fc.assert(
    fc.property(drawn, async ({ owed, steps }) => {
      const look = { date: "2026-12-24", checkedAt: 1 } as const
      const app = await openMoney({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan],
        balanceChecks: [
          checkRow("Main bank", 90_00_000_00, look),
          checkRow("Bike loan", -owed, look),
        ],
        items: [
          itemRow("Bike loan", {
            ...{ entryKind: "move", label: "loan", toAccountId: loan.id, rateBps: 1_200 },
            ...{ startsOn: "2027-01-05", amount: 500_00 },
          }),
        ],
      })
      const held = async () => {
        const { balances } = await app.history({ months: 6 })
        const ends = balances.find(({ accountId }) => accountId === loan.id)?.ends
        if (ends === undefined) throw new Error("no months")
        return { now: (await app.account("Bike loan")).balance, ends }
      }
      const isThere = async () => (await app.lists()).accounts.some(({ id }) => id === loan.id)

      for (const [index, step] of steps.entries()) {
        const day = addDays(app.clock.today, step.wait)
        app.clock.today = day
        app.clock.now = Date.parse(`${day}T06:30:00Z`) + index
        if (step.runsJob) await app.assumeBills()
        const account = await app.account("Bike loan")
        const { id, version, closed, balance } = account
        const change = async () => {
          if (closed) return app.reopenAccount(account)
          if (step.does === "close") return app.closeAccount({ id, version, insteadId: null })
          if (step.does === "end") {
            const amount = account.payment?.amount ?? 1
            return app.endLoanPayment({ loanId: id, amount, to: null })
          }
          const { name, typeId, behaviour, colour } = account
          const { rateBps, paymentDay, payment } = step
          const details = { rateBps, paymentDay, payment, paidFromId: bank }
          const saved = { id, version, name, typeId, behaviour, colour, opening: null, details }
          return app.saveAccount(saved)
        }
        try {
          if (!closed && (step.does === "pay" || step.does === "borrow")) {
            const isPaid = step.does === "pay"
            const amount = isPaid && step.clears ? 0 - balance : step.amount
            if (amount <= 0) continue
            await app.saveEntry({
              ...{ id: idOf(`Entry ${String(index)}`), version: 0, kind: "move", amount },
              ...{ accountId: isPaid ? bank : id, toAccountId: isPaid ? id : bank },
              ...{ date: addDays(day, -step.late), note: "", categoryId: null },
              ...{ beforeCheck: false, toBeforeCheck: false },
            })
            continue
          }
          const before = await held()
          const done = await change()
          // One that was closed before anything happened on it is gone.
          if (!(await isThere())) return
          const what = closed ? "show again" : step.does
          expect(await held(), `${what} on ${day}`).toEqual(before)
          seen.set(what, (seen.get(what) ?? 0) + 1)
          if (!step.undoes || done.changeId === null) continue
          await app.undo(done)
          expect(await held(), `undo of ${what} on ${day}`).toEqual(before)
          seen.set("undo", (seen.get("undo") ?? 0) + 1)
        } catch (error) {
          // What the app refuses, such as closing one that still owes something.
          if (!(error instanceof AppError)) throw error
        }
      }
    }),
    { numRuns: Math.ceil(cases / 20) },
  )
  expect([...seen.keys()].toSorted()).toEqual(["close", "end", "show again", "terms", "undo"])
})
