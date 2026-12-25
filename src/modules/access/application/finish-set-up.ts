import type { MoneyReader } from "@/modules/money/application"
import { type AccountType, type Category, startLists } from "@/modules/money/domain"
import type { SettingsReader } from "@/modules/settings/application"
import type { StoredSettings } from "@/modules/settings/domain"
import type { Committer } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type AddAnswer,
  challengeIn,
  type Device,
  type Grant,
  type NewCodes,
  type Owner,
  type Passkey,
  type RecoveryCode,
} from "../domain"
import { begin } from "./begin"
import { checkChallenge } from "./challenges"
import type { AccessReader, PasskeyChecker, Secrets } from "./ports"
import { shown } from "./recovery-codes"
import { newRow } from "./rows"
import { refuseSecondOwner } from "./start-set-up"
import type { WithTokens } from "./tokens"

interface Ports {
  access: Pick<AccessReader, "owner">
  settings: SettingsReader
  money: Pick<MoneyReader, "hasLists">
  passkeys: Pick<PasskeyChecker, "finishAdd">
  secrets: Secrets
  commit: Committer<{
    owner: Owner
    passkeys: Passkey
    devices: Device
    grants: Grant
    recoveryCodes: RecoveryCode
    settings: StoredSettings
    accountTypes: AccountType
    categories: Category
  }>
}

/** Set-up can open again after every way in was lost. The lists stayed then, like all records. */
async function firstLists(money: Ports["money"]) {
  if (await money.hasLists()) return []
  const { types, categories } = startLists()
  return [
    ...types.map((row) => ({ op: "insert", table: "accountTypes", row }) as const),
    ...categories.map((row) => ({ op: "insert", table: "categories", row }) as const),
  ]
}

interface Given {
  answer: AddAnswer
  /** What to call this device. */
  name: string
  /** Of this device. From now on a day is a day there. */
  timeZone: string
}

/** The first passkey makes its holder the owner, signs this device in and writes the first lists. */
export const makeFinishSetUp =
  (ports: Ports): UseCase<Given, WithTokens<NewCodes>> =>
  async ({ answer, name, timeZone }, context) => {
    const { access, settings, money, passkeys, secrets, commit } = ports
    await refuseSecondOwner(access)
    const { now, deviceId, grant } = context
    if (grant?.kind !== "set-up") throw new AppError("rule", "Enter the set-up code again.")

    const wanted = { purpose: "set-up", deviceId } as const
    const { challenge, once } = await checkChallenge(secrets, challengeIn(answer), wanted, now)
    const added = await passkeys.finishAdd(answer, challenge)

    const { codes, changes, tokens } = await begin(secrets, { added, name, now, oldCodes: [] })
    const owner: Owner = { ...newRow(), id: "owner", codesSavedAt: null }
    const before = await settings.row()
    await commit.commit(
      [
        { op: "insert", table: "owner", row: owner },
        ...changes,
        { op: "update", table: "settings", before, after: { ...before, timeZone } },
        ...(await firstLists(money)),
      ],
      {
        label: "Set-up",
        undo: false,
        once: [{ kind: "owner", key: "owner" }, { kind: "grant", key: grant.id }, once],
      },
      context,
    )
    return { answer: shown(codes, owner), ...tokens }
  }
