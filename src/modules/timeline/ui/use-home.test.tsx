import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page } from "vitest/browser"
import { make } from "@/client/changes"
import { followDays } from "@/client/day-turn"
import { makeQueryClient } from "@/client/query-client"
import { useNotice } from "@/client/stores/notice"
import { snapshot } from "../../../../tests/fixtures/timeline"
import { fakeServer } from "../../../../tests/helpers/fake-server"
import { show } from "../../../../tests/helpers/show"
import { type Home, timelineContracts } from "../domain"
import { useHome } from "./use-home"

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const minute = 60_000
const evening = new Date(2026, 11, 25, 23, 50).getTime()

const homeOf = (today: Home["snapshot"]["today"]): Home => ({
  snapshot: snapshot({ today }),
  addedToday: [],
  glance: { money: { days: [] } },
  putOff: [],
})

function Day() {
  const home = useHome()
  return <p>{home.is === "there" ? home.data.snapshot.today : home.is}</p>
}

let client: ReturnType<typeof makeQueryClient>
let server: ReturnType<typeof fakeServer>
let stop: () => void

const says = (text: string) => expect.element(page.getByText(text)).toBeVisible()
const comeBack = () => document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
/** The network answers when the test says so. */
function hold(answer: Home) {
  const { promise, resolve } = Promise.withResolvers<Home>()
  server.on(timelineContracts.home, () => promise)
  return () => {
    resolve(answer)
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: evening })
  server = fakeServer()
  server.on(timelineContracts.home, () => homeOf("2026-12-25"))
  client = makeQueryClient()
  stop = () => undefined
  show(
    <QueryClientProvider client={client}>
      <Day />
    </QueryClientProvider>,
  )
  await says("2026-12-25")
})
afterEach(() => {
  stop()
  useNotice.setState({ notice: null })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("asks for everything in one request", () => {
  expect(server.asked(timelineContracts.home)).toHaveLength(1)
})

it("shows no figure of yesterday to somebody who comes back the next morning", async () => {
  vi.setSystemTime(evening + 8 * 60 * minute)
  const release = hold(homeOf("2026-12-26"))
  comeBack()
  await says("loading")
  release()
  await says("2026-12-26")
})

it("keeps what it shows while it reads again on the same day", async () => {
  vi.setSystemTime(evening + 5 * minute)
  const release = hold(homeOf("2026-12-25"))
  comeBack()
  await expect.poll(() => server.asked(timelineContracts.home)).toHaveLength(2)
  await says("2026-12-25")
  release()
  await says("2026-12-25")
})

it("goes over to the new day while it is open", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: evening })
  stop = followDays(client, zone)
  const release = hold(homeOf("2026-12-26"))
  await vi.advanceTimersByTimeAsync(11 * minute)
  vi.useFakeTimers({ toFake: ["Date"], now: evening + 11 * minute })
  await says("loading")
  release()
  await says("2026-12-26")
})

it("does not take a figure of yesterday for new because something was changed", async () => {
  vi.setSystemTime(evening + 11 * minute)
  hold(homeOf("2026-12-26"))
  const { promise } = Promise.withResolvers<() => void>()
  make(client, {
    preview: (cached) => {
      cached.update(timelineContracts.home, {}, (home) => ({ ...home }))
    },
    send: () => promise,
  })
  await says("loading")
})
