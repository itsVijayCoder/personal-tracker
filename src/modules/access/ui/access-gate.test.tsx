import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { makeQueryClient } from "@/client/query-client"
import { useLock } from "@/client/stores/lock"
import { Amount } from "@/components/patterns/amount"
import { readStored, setPreferences, usePreferences } from "@/components/preferences/preferences"
import { readSettings, type Settings, settingsContracts } from "@/modules/settings/domain"
import { useAnswer } from "@/client/use-answer"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { fakePasskeys, usedPasskey, useOptions } from "../../../../tests/helpers/passkey"
import { show } from "../../../../tests/helpers/show"
import { accessContracts as routes, type AccessState } from "../domain"
import { AccessGate, SetUpScreen } from "."
import { lockNow, useGate } from "./gate"

const router = vi.hoisted(() => ({ path: "/money", replace: vi.fn<(path: string) => void>() }))
vi.mock("next/navigation", () => ({ usePathname: () => router.path, useRouter: () => router }))

let server: ReturnType<typeof fakeServer>
let passkeys: ReturnType<typeof fakePasskeys>
let state: AccessState
let client: ReturnType<typeof makeQueryClient>
let settings: Settings

const open = { is: "unlocked", missing: null } as const
const locked = (pinTriesLeft: number | null = 5, fingerprintFirst = true) =>
  ({ is: "locked", pinTriesLeft, fingerprintFirst }) as const
const done = { ok: true } as const

/** A page with a figure that comes from the server. */
function Money() {
  const answer = useAnswer(settingsContracts.get, {})
  return (
    <div id="content" tabIndex={-1}>
      <h1>Money</h1>
      <p>{answer.is === "there" ? "57000 left" : ""}</p>
      <input aria-label="Note" />
    </div>
  )
}

const start = (children = <Money />) => {
  client = makeQueryClient()
  show(
    <QueryClientProvider client={client}>
      <AccessGate>{children}</AccessGate>
    </QueryClientProvider>,
  )
}
const button = (name: string) => page.getByRole("button", { name, exact: true })
const heading = (name: string) => page.getByRole("heading", { name })
const text = () => document.body.textContent
const pin = (digits: string) => userEvent.keyboard(digits)

beforeEach(() => {
  router.path = "/money"
  router.replace.mockClear()
  useGate.setState(useGate.getInitialState(), true)
  useLock.setState({ state: "open" })
  setPreferences(usePreferences.getInitialState())
  passkeys = fakePasskeys()
  // The browser wants a press first, as most of these tests press.
  passkeys.refuse("NotAllowedError")
  state = open
  settings = readSettings(settingsRow())
  server = fakeServer()
  server.on(routes.state, () => state)
  server.on(routes.touch, () => done)
  server.on(settingsContracts.get, () => settings)
  server.on(routes.lock, () => {
    state = locked()
    return done
  })
  server.on(routes.startUnlock, () => useOptions)
  server.on(routes.finishUnlock, () => {
    state = open
    return done
  })
  server.on(routes.unlockWithPin, () => {
    state = open
    return done
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("a locked page", () => {
  beforeEach(async () => {
    start()
    await expect.element(page.getByText("57000 left")).toBeVisible()
    page.getByRole("textbox").element().focus()
    lockNow(client)
  })

  it("has no figure, no field and nothing that the keyboard reaches behind it", async () => {
    // At once, before the server has answered.
    await vi.waitFor(() => {
      expect(text()).not.toContain("57000")
    })
    await expect.element(heading("Hello again")).toHaveFocus()
    expect(heading("Money").elements()).toEqual([])
    expect(document.querySelectorAll("input, textarea, [contenteditable], form")).toHaveLength(0)
    const reached = new Set<string | null>()
    for (let press = 0; press < 5; press++) {
      await userEvent.keyboard("{Tab}")
      reached.add(
        document.activeElement?.getAttribute("aria-label") ??
          document.activeElement?.textContent ??
          null,
      )
    }
    expect([...reached].filter((name) => name !== document.body.textContent)).toEqual(
      expect.arrayContaining(["Use MPIN"]),
    )
    expect(
      client
        .getQueryCache()
        .getAll()
        .map(({ state: { data } }) => data),
    ).not.toContain(settings)
    // Somebody who has just locked it does not want to be asked.
    expect(passkeys.asked).toEqual([])
  })

  it("comes back on the same page after a fingerprint, with everything read again", async () => {
    passkeys.refuse(undefined)
    await userEvent.click(page.getByRole("button", { name: /^Unlock with/ }))
    await expect.element(page.getByText("57000 left")).toBeVisible()
    expect(server.asked(routes.finishUnlock)).toEqual([{ answer: usedPasskey }])
    expect(server.asked(settingsContracts.get).length).toBeGreaterThan(1)
    expect(document.activeElement?.id).toBe("content")
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("comes back after the MPIN", async () => {
    await userEvent.click(button("Use MPIN"))
    await expect.element(button("1")).toHaveFocus()
    await pin("485173")
    await expect.element(page.getByText("57000 left")).toBeVisible()
    expect(server.asked(routes.unlockWithPin)).toEqual([{ pin: "485173" }])
  })
})

describe("the MPIN", () => {
  const wrong = (left: number) => {
    server.on(routes.unlockWithPin, () => {
      state = locked(left)
      return Response.json(
        { code: "rule", message: "Wrong MPIN.", detail: { left: String(left) } },
        { status: 422 },
      )
    })
  }
  beforeEach(async () => {
    state = locked()
    start()
    await userEvent.click(button("Use MPIN"))
  })

  it("says how many tries are left, and is off after the last", async () => {
    wrong(1)
    await pin("111112")
    await expect.element(page.getByText(/Wrong MPIN\. 1 try left\./)).toBeVisible()
    wrong(0)
    await pin("111113")
    await expect.element(page.getByText(/^MPIN is off on this/)).toBeVisible()
    await expect.element(button("1")).toBeDisabled()
    // The fingerprint turns it on again.
    passkeys.refuse(undefined)
    await userEvent.click(page.getByRole("button", { name: /^Use (?!MPIN|a recovery)/ }))
    await expect.element(heading("Money")).toBeVisible()
  })

  it("leads to a recovery code when neither it nor the passkey works", async () => {
    expect(button("Use a recovery code").elements()).toEqual([])
    wrong(0)
    await pin("111113")
    await userEvent.click(button("Use a recovery code"))
    await expect.element(heading("Use a recovery code")).toBeVisible()
  })

  it("can be typed again when nobody knows what became of the last try", async () => {
    server.on(routes.unlockWithPin, () => refuse("unexpected", "Something went wrong."))
    await pin("485173")
    await expect.element(page.getByText(/That did not reach the app\./)).toBeVisible()
    server.on(routes.unlockWithPin, () => {
      state = open
      return done
    })
    await pin("485173")
    await expect.element(heading("Money")).toBeVisible()
  })

  it("opens the app if a try had worked though its answer was lost", async () => {
    server.on(routes.unlockWithPin, () => {
      state = open
      return Promise.reject(new TypeError("Failed to fetch"))
    })
    await pin("485173")
    await expect.element(heading("Money")).toBeVisible()
  })
})

describe("opening the app", () => {
  it("asks for the fingerprint without a press where the browser allows it", async () => {
    state = locked()
    passkeys.refuse(undefined)
    start()
    await expect.element(heading("Money")).toBeVisible()
    expect(passkeys.asked).toHaveLength(1)
  })

  it("says nothing when the browser wants a press first, but does after one", async () => {
    state = locked()
    start()
    await vi.waitFor(() => {
      expect(passkeys.asked).toHaveLength(1)
    })
    await expect.element(heading("Hello again")).toBeVisible()
    expect(page.getByRole("alert").element().textContent).toBe("")
    expect(button("Use a recovery code").elements()).toEqual([])
    await userEvent.click(page.getByRole("button", { name: /^Unlock with/ }))
    await expect.element(page.getByText("That did not work. Try again.")).toBeVisible()
    await expect.element(button("Use a recovery code")).toBeVisible()
  })

  it("starts with the MPIN and does not ask for the fingerprint where that was chosen", async () => {
    state = locked(5, false)
    passkeys.refuse(undefined)
    start()
    await expect.element(button("1")).toBeVisible()
    expect(passkeys.asked).toEqual([])
    await pin("485173")
    await expect.element(heading("Money")).toBeVisible()
  })

  it("starts with the fingerprint when the MPIN is off, whatever was chosen", async () => {
    state = locked(0, false)
    start()
    await expect.element(page.getByRole("button", { name: /^Unlock with/ })).toBeVisible()
    expect(passkeys.asked).toEqual([])
  })

  it("takes a press instead of a request that the browser never answers", async () => {
    state = locked()
    passkeys.refuse(undefined)
    passkeys.hang()
    start()
    await vi.waitFor(() => {
      expect(passkeys.asked).toHaveLength(1)
    })
    await userEvent.click(page.getByRole("button", { name: /^Unlock with/ }))
    await expect.element(heading("Money")).toBeVisible()
    expect(passkeys.asked).toHaveLength(2)
  })

  it("without an MPIN offers none, and one that is off is explained", async () => {
    state = locked(null)
    start()
    await expect.element(heading("Hello again")).toBeVisible()
    expect(button("Use MPIN").elements()).toEqual([])
    state = locked(0)
    window.dispatchEvent(new Event("online"))
    await expect.element(page.getByText(/^MPIN is off. Five wrong tries on this/)).toBeVisible()
    await expect.element(button("Use a recovery code")).toBeVisible()
  })

  it("without a connection says that figures need one, and tries again", async () => {
    server.on(routes.state, () => Promise.reject(new TypeError("Failed to fetch")))
    start()
    await expect.element(page.getByText("Your figures need a connection.")).toBeVisible()
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("The app cannot be reached. Check the connection and try again.")
    expect(heading("Money").elements()).toEqual([])
    server.on(routes.state, () => state)
    await userEvent.click(button("Try again"))
    await expect.element(heading("Money")).toBeVisible()
  })
})

describe("putting the app away", () => {
  const leave = () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
  }

  it.each([true, false])("covers the page as chosen in Settings: %s", async (cover) => {
    settings = { ...settings, cover }
    start()
    await expect.element(page.getByText("57000 left")).toBeVisible()
    leave()
    expect(useGate.getState().covered).toBe(cover)
  })

  it("covers it while nobody knows what was chosen", async () => {
    server.on(settingsContracts.get, () => refuse("rule", "Not now."))
    start()
    await expect.element(heading("Money")).toBeVisible()
    leave()
    expect(useGate.getState().covered).toBe(true)
  })
})

describe("the look that was chosen", () => {
  const { dataset } = document.documentElement
  afterEach(() => {
    setPreferences(usePreferences.getInitialState())
  })

  it("comes from another device once this one is open, and the lock keeps it", async () => {
    settings = { ...settings, theme: "night", sky: "sea", sign: "Rs", hidden: true }
    state = locked()
    start()
    await expect.element(heading("Hello again")).toBeVisible()
    // Before that, nobody has said who is here.
    expect(server.asked(settingsContracts.get)).toEqual([])
    expect(usePreferences.getState().hidden).toBe(false)
    await vi.waitFor(() => {
      expect(passkeys.asked).toHaveLength(1)
    })
    passkeys.refuse(undefined)
    await userEvent.click(page.getByRole("button", { name: /^Unlock with/ }))
    // Amounts are hidden before the settings are here, so that does not say that they are.
    await expect.poll(() => usePreferences.getState().sign).toBe("Rs")
    expect(dataset).toMatchObject({ theme: "night", sky: "sea" })
    expect(readStored().hidden).toBe(true)

    lockNow(client)
    await expect.element(heading("Hello again")).toBeVisible()
    expect(dataset).toMatchObject({ theme: "night", sky: "sea" })
  })

  it("hides every figure until it is known whether they were hidden on another device", async () => {
    settings = { ...settings, hidden: true }
    const answer = Promise.withResolvers<Settings>()
    server.on(settingsContracts.get, () => answer.promise)
    start(<Amount value={57_000_00} />)
    await expect.element(page.getByText("₹••••")).toBeVisible()
    expect(text()).not.toContain("57,000")
    // Nobody has chosen it, so the device does not keep it.
    expect(readStored().hidden).toBe(false)
    answer.resolve(settings)
    await expect.poll(() => readStored().hidden).toBe(true)
    expect(text()).not.toContain("57,000")
  })

  it("shows the figures once it is known that they are not hidden", async () => {
    start(<Amount value={57_000_00} />)
    await expect.element(page.getByText("₹57,000")).toBeVisible()
  })

  it("hides nothing again on the way to another page, and all again after a lock", async () => {
    const figures = <Amount value={57_000_00} />
    start(figures)
    await expect.element(page.getByText("₹57,000")).toBeVisible()
    let hid = 0
    const stop = usePreferences.subscribe(({ hidden }) => (hid += hidden ? 1 : 0))
    onTestFinished(stop)
    server.on(settingsContracts.get, () => Promise.withResolvers<Settings>().promise)
    // The pages of the door hold their own answers, so the settings are read again.
    show(null)
    start(figures)
    await expect.element(page.getByText("₹57,000")).toBeVisible()
    // What was just said would go away with them, as it can name an amount.
    expect(hid).toBe(0)

    lockNow(client)
    await expect.element(heading("Hello again")).toBeVisible()
    passkeys.refuse(undefined)
    await userEvent.click(page.getByRole("button", { name: /^Unlock with/ }))
    await expect.element(page.getByText("₹••••")).toBeVisible()
  })

  it("follows a change that was made elsewhere, when it is read again", async () => {
    start()
    await expect.element(page.getByText("57000 left")).toBeVisible()
    settings = { ...settings, buttons: "violet" }
    await client.invalidateQueries()
    await expect.poll(() => dataset.buttons).toBe("violet")
  })

  it("stays as the device has it while the settings cannot be read", async () => {
    setPreferences({ hidden: true, sky: "dawn" })
    server.on(settingsContracts.get, () => refuse("rule", "Not now."))
    start()
    await expect.element(heading("Money")).toBeVisible()
    await vi.waitFor(() => {
      expect(server.asked(settingsContracts.get)).not.toEqual([])
    })
    expect(usePreferences.getState()).toMatchObject({ hidden: true, sky: "dawn" })
  })
})

describe("signed out", () => {
  it("asks the server once more, because an unlock in another tab changes the token", async () => {
    start()
    await expect.element(heading("Money")).toBeVisible()
    closeApp(client, "signed_out")
    await vi.waitFor(() => {
      expect(server.asked(routes.state)).toHaveLength(2)
    })
    await expect.element(heading("Money")).toBeVisible()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it.each([
    [false, "/sign-in"],
    [true, "/set-up"],
  ])("leads to the door, set-up open: %s", async (setUpOpen, place) => {
    state = { is: "signed_out", setUpOpen }
    start()
    await expect.poll(() => router.replace.mock.calls).toEqual([[place]])
    expect(heading("Money").elements()).toEqual([])
  })
})

describe("two tabs", () => {
  /** What another tab of this browser hears and says. */
  let other: BroadcastChannel
  let heard: number
  beforeEach(async () => {
    heard = 0
    other = new BroadcastChannel("access")
    other.addEventListener("message", () => (heard += 1))
    start()
    await expect.element(page.getByText("57000 left")).toBeVisible()
  })
  afterEach(() => {
    other.close()
  })

  it("close together, also when this one cannot reach the server", async () => {
    server.on(routes.state, () => Promise.reject(new TypeError("Failed to fetch")))
    other.postMessage("closed")
    await expect.element(page.getByText("Your figures need a connection.")).toBeVisible()
    expect(text()).not.toContain("57000")
  })

  it("stay open when the server says that nothing has changed", async () => {
    other.postMessage("closed")
    await vi.waitFor(() => {
      expect(server.asked(routes.state)).toHaveLength(2)
    })
    await expect.element(page.getByText("57000 left")).toBeVisible()
    expect(heard).toBe(0)
  })

  it("hear of a lock once the server knows it, and answer nothing", async () => {
    let known = false
    server.on(routes.lock, () => {
      expect(heard).toBe(0)
      known = true
      state = locked()
      return done
    })
    lockNow(client)
    await vi.waitFor(() => {
      expect(heard).toBe(1)
    })
    expect(known).toBe(true)
  })
})

it("tells the server about a lock that was made without a connection, before it opens again", async () => {
  start()
  await expect.element(heading("Money")).toBeVisible()
  const lost = () => Promise.reject(new TypeError("Failed to fetch"))
  server.on(routes.lock, lost)
  lockNow(client)
  await expect.element(page.getByText("Your figures need a connection.")).toBeVisible()
  // The server still has it as unlocked.
  await userEvent.click(button("Try again"))
  await expect.element(page.getByText("Your figures need a connection.")).toBeVisible()
  server.on(routes.lock, () => {
    state = locked()
    return done
  })
  await userEvent.click(button("Try again"))
  await expect.element(page.getByRole("button", { name: /^Unlock with/ })).toBeVisible()
  expect(heading("Money").elements()).toEqual([])
})

it("goes on with set-up where a refresh interrupted it, with new codes", async () => {
  router.path = "/set-up"
  state = { is: "unlocked", missing: "codes" }
  passkeys.refuse(undefined)
  server.on(routes.startFresh, () => useOptions)
  server.on(routes.finishFresh, () => {
    server.on(routes.newCodes, () => ({ codes: ["TEST AAAA TEST AAAA"], version: 3 }))
    return done
  })
  server.on(routes.newCodes, () => refuse("needs_fresh", "Check again."))
  server.on(routes.codesSaved, () => {
    state = open
    return done
  })
  start(<SetUpScreen />)
  await expect.element(page.getByText("Step 3 of 7")).toBeVisible()
  await userEvent.click(button("Show new codes"))
  await expect.element(page.getByText("TEST AAAA TEST AAAA")).toBeVisible()
  // Nobody goes on without having saved them.
  await userEvent.click(button("Continue"))
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Save them first, then tick the box.")
  await userEvent.click(page.getByText("I have saved these"))
  await userEvent.click(button("Continue"))
  await expect.poll(() => router.replace.mock.calls).toEqual([["/"]])
  expect(server.asked(routes.codesSaved)).toEqual([{ version: 3 }])
  expect(useGate.getState().codes).toBeNull()
})

it("has the MPIN chosen twice, and refuses one that is easy to guess", async () => {
  router.path = "/set-up"
  state = { is: "unlocked", missing: "pin" }
  server.on(routes.setPin, () => {
    state = { is: "unlocked", missing: "codes" }
    return done
  })
  start(<SetUpScreen />)
  await expect.element(heading("Choose an MPIN")).toBeVisible()
  await pin("123456")
  await expect.element(page.getByText(/Not six digits in a row\./)).toBeVisible()
  await pin("485173")
  await expect.element(page.getByText(/Type it again/)).toBeVisible()
  await pin("485174")
  await expect.element(page.getByText(/The two were not the same\./)).toBeVisible()
  await pin("485173485173")
  await expect.element(heading("Save these codes")).toBeVisible()
  expect(server.asked(routes.setPin)).toEqual([{ pin: "485173" }])
})

it("stays open during set-up while somebody is there, and covers it when they leave", async () => {
  router.path = "/set-up"
  state = { is: "unlocked", missing: "codes" }
  start(<SetUpScreen />)
  await expect.element(heading("Save these codes")).toBeVisible()
  // Without a report the server would lock after a minute.
  await vi.waitFor(() => {
    expect(server.asked(routes.touch)).toHaveLength(1)
  })
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
  document.dispatchEvent(new Event("visibilitychange"))
  expect(useGate.getState().covered).toBe(true)
})

it("forgets codes that were not saved when the app locks", async () => {
  router.path = "/set-up"
  state = { is: "unlocked", missing: "codes" }
  useGate.setState({ codes: { codes: ["TEST AAAA TEST AAAA"], version: 1 } })
  start(<SetUpScreen />)
  await expect.element(page.getByText("TEST AAAA TEST AAAA")).toBeVisible()
  lockNow(client)
  await expect.element(heading("Hello again")).toBeVisible()
  expect(JSON.stringify(useGate.getState())).not.toContain("TEST AAAA")
})

it("reads the figures again when midnight passes while somebody is there", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    vi.setSystemTime(new Date(2026, 11, 25, 23, 59, 30))
    start()
    await expect.element(page.getByText("57000 left")).toBeVisible()
    const before = server.asked(settingsContracts.get).length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(server.asked(settingsContracts.get)).toHaveLength(before)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(server.asked(settingsContracts.get).length).toBeGreaterThan(before)
  } finally {
    vi.useRealTimers()
  }
})
