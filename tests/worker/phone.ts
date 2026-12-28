import { env } from "cloudflare:workers"
import type * as z from "zod"
import sql from "../../scripts/lost-everything.sql"
import { hashPin } from "../../src/modules/access/application"
import { accessContracts } from "../../src/modules/access/domain"
import { routes } from "../../src/server/app"
import { makeSecrets } from "../../src/platform/crypto"
import { type Container, makeContainer, makeStores } from "../../src/server/container"
import { toBase64Url } from "../../src/shared/bytes"
import type { Contract } from "../../src/shared/contract"
import { fixedNow } from "../helpers/clock"
import { type Authenticator, makeAuthenticator } from "./authenticator"
import { origin, requestFor } from "./requests"

export const start = Date.parse(fixedNow)

export interface Answer<O> {
  status: number
  body: O & { code?: string; message?: string; detail?: Record<string, string> }
  /** As the server wrote them. */
  cookies: string[]
}

/** Made once, as in the Worker, so that `check:limits` measures what a request really does. */
const stores = makeStores(env)

/** The real container at a chosen time. Its clock moves only when a test says so. */
export const containerAt = (now: number): Container => ({
  ...makeContainer(env, stores),
  clock: { now: () => now },
})

/** The app on a device of its own: it keeps cookies, knows the time and has a fingerprint reader. */
export class Phone {
  readonly cookies = new Map<string, string>()
  now = start
  /** What a test wants to be different on the server. */
  change: (use: Container) => Container = (use) => use

  private constructor(readonly fingerprint: Authenticator) {}

  /** A second phone with the same `fingerprint` has the same passkey, as phones of one person do. */
  static async new(fingerprint?: Authenticator): Promise<Phone> {
    return new Phone(fingerprint ?? (await makeAuthenticator(origin)))
  }

  async send<I extends z.ZodType, O>(
    contract: Contract<I, O>,
    input: z.input<I>,
  ): Promise<Answer<O>> {
    const route = routes.find(({ path }) => path === contract.path)
    if (route === undefined) throw new Error(`no route ${contract.path}`)
    const cookie = Array.from(this.cookies, (one) => one.join("=")).join("; ")
    const headers = { origin, ...(cookie !== "" && { cookie }) }
    const use = this.change(containerAt(this.now))
    const response = await route.handle(requestFor(contract, input, headers), use)

    const cookies = response.headers.getSetCookie()
    for (const one of cookies) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(one) ?? []
      if (one.includes("Max-Age=0;")) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return { status: response.status, body: await response.json(), cookies }
  }

  /**
   * Lets something else happen once the next request for this use case was let in, as another
   * request could. The request then goes on with what it was let in with.
   */
  interrupt<Area extends "access" | "settings">(
    area: Area,
    name: keyof Container[Area],
    happens: () => Promise<unknown>,
  ): void {
    this.change = (use) => ({
      ...use,
      [area]: {
        ...use[area],
        [name]: async (...given: never[]) => {
          this.change = (as) => as
          await happens()
          return (use[area][name] as (...all: never[]) => unknown)(...given)
        },
      },
    })
  }

  /** Enters the code and answers with a new passkey. */
  async setUp(different: Parameters<Authenticator["add"]>[1] = {}) {
    const { body } = await this.send(accessContracts.startSetUp, { code: env.SET_UP_CODE })
    return this.send(accessContracts.finishSetUp, {
      answer: await this.fingerprint.add(body.challenge, different),
      name: "Ravi's phone",
      timeZone: "Asia/Kolkata",
    })
  }

  /** Signs in with the passkey of the fingerprint reader. */
  async signIn(different: Parameters<Authenticator["use"]>[1] = {}) {
    const { body } = await this.send(accessContracts.startSignIn, {})
    const answer = await this.fingerprint.use(body.challenge, different)
    return this.send(accessContracts.finishSignIn, { answer, name: "Another device" })
  }

  /** Opens it with the fingerprint. */
  async unlock() {
    const { body } = await this.send(accessContracts.startUnlock, {})
    const answer = await this.fingerprint.use(body.challenge)
    return this.send(accessContracts.finishUnlock, { answer })
  }

  /** Confirms with the fingerprint, which allows one sensitive thing. */
  async confirm() {
    const { body } = await this.send(accessContracts.startFresh, {})
    const answer = await this.fingerprint.use(body.challenge)
    return this.send(accessContracts.finishFresh, { answer })
  }

  /** Makes a passkey for whoever has this recovery code. */
  async recover(code: string) {
    const { body } = await this.send(accessContracts.startRecovery, { code })
    const answer = await this.fingerprint.add(body.challenge)
    return this.send(accessContracts.finishRecovery, { answer, name: "New phone" })
  }
}

/** Stores an MPIN as the app does, in place of the one there was. */
export async function choosePin(pin: string): Promise<void> {
  const secrets = makeSecrets(env.HMAC_KEY)
  const salt = toBase64Url(secrets.random(16))
  const hash = await hashPin(secrets, { pin, salt })
  await env.DB.prepare("INSERT OR REPLACE INTO pins (id, hash, salt) VALUES ('pins', ?, ?)")
    .bind(hash, salt)
    .run()
}

/** Takes the app back to the day before set-up, with the file that the owner would use. */
export async function forgetEverybody(): Promise<void> {
  await env.DB.batch(sql.match(/^DELETE.*$/gm)?.map((one) => env.DB.prepare(one)) ?? [])
}
