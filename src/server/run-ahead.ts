import { makePutOff } from "@/modules/decisions/application"
import { toBase64Url } from "@/shared/bytes"
import type { Change, AnyRows, Stored } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { makeNowhere, nowhere } from "./container"
import type { Route } from "./define-route"
import { runMoney } from "./made-up-money"

const bytesOf = (text: string) => new TextEncoder().encode(text)

/** One change of each kind, of rows that are nowhere. */
function madeUpChanges(): Change<AnyRows>[] {
  const row = (id: string): Stored => ({ id, version: 0, updatedAt: 0 })
  return [
    { op: "insert", table: "devices", row: row("new") },
    { op: "update", table: "passkeys", before: row("old"), after: { ...row("old"), version: 1 } },
    { op: "delete", table: "grants", before: row("gone") },
  ]
}

/** With stores of its own, as what can be undone needs a new id. */
const putOff = makePutOff({
  decisions: { find: () => Promise.resolve([]) },
  commit: { commit: () => Promise.resolve({ changeId: null }) },
})

/** An answer that nobody can have signed, as its key is no point of the curve. */
async function madeUpAnswer() {
  const host = await crypto.subtle.digest("SHA-256", bytesOf(new URL(nowhere).hostname))
  const said = { type: "webauthn.get", challenge: "AA", origin: nowhere }
  const number = [0x58, 32, ...new Uint8Array(32)]
  return {
    answer: {
      id: "AA",
      rawId: "AA",
      type: "public-key" as const,
      response: {
        clientDataJSON: toBase64Url(bytesOf(JSON.stringify(said))),
        // The host, that a finger was there and was checked, and how often it was.
        authenticatorData: toBase64Url(new Uint8Array([...new Uint8Array(host), 5, 0, 0, 0, 1])),
        signature: toBase64Url(new Uint8Array([0x30, 6, 2, 1, 1, 2, 1, 1])),
      },
    },
    passkey: {
      ...{ id: "", version: 0, updatedAt: 0, name: "", lastUsedAt: null },
      credentialId: "AA",
      // ES256 in the way of COSE, with zero for both numbers.
      publicKey: toBase64Url(
        new Uint8Array([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, ...number, 0x22, ...number]),
      ),
      signCount: 0,
      transports: [],
    },
  }
}

/**
 * Runs once, while the Worker starts, what takes long the first time: JavaScript is only compiled
 * when it runs. Cloudflare counts the start apart, and a request has 10 ms on the free plan. All of
 * it is made up, reaches no database and is thrown away.
 */
export async function runAhead(
  routes: readonly { input: Pick<Route["input"], "safeParse"> }[],
  { passkeys, commit, use }: ReturnType<typeof makeNowhere> = makeNowhere(),
): Promise<void> {
  for (const { input } of routes) input.safeParse({})
  const context = await use.readContext(0)
  await commit.commit(
    madeUpChanges(),
    { label: "", undo: false, once: [{ kind: "challenge", key: "" }] },
    context,
  )
  await runMoney()
  const card = { key: "", until: addDays(context.today, 1), amount: null }
  await putOff({ cards: [card] }, context)
  await use.access.clearExpired({}, context)
  await use.settings.clearUndo({}, context)
  await use.quietJobs.has("", context)
  await use.quietJobs.add("", context)
  const { answer, passkey } = await madeUpAnswer()
  await passkeys.finishUse(answer, "AA", passkey).catch(() => undefined)
}
