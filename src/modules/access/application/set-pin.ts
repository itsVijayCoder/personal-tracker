import { toBase64Url } from "@/shared/bytes"
import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { type Done, type Pin, pinProblem } from "../domain"
import { spendFresh } from "./fresh-check"
import { hashPin } from "./hash-pin"
import type { AccessReader, Secrets } from "./ports"
import { newRow } from "./rows"

const saltBytes = 16

/** Chooses the MPIN of the account, or another one in its place. */
export const makeSetPin =
  (ports: {
    access: Pick<AccessReader, "pin">
    secrets: Pick<Secrets, "hmac" | "random">
    commit: Committer<{ pins: Pin }>
  }): UseCase<{ pin: string }, Done> =>
  async ({ pin }, context) => {
    if (pinProblem(pin) !== null) {
      throw new AppError("rule", "This MPIN is too easy to guess. Choose another one.")
    }
    const salt = toBase64Url(ports.secrets.random(saltBytes))
    const hash = await hashPin(ports.secrets, { pin, salt })
    const before = await ports.access.pin()
    await ports.commit.commit(
      [
        before === null
          ? { op: "insert", table: "pins", row: { ...newRow(), id: "pins", hash, salt } }
          : { op: "update", table: "pins", before, after: { ...before, hash, salt } },
      ],
      { label: "MPIN", undo: false, once: [spendFresh(context)] },
      context,
    )
    return { ok: true }
  }
