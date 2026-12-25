import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { now } from "@/client/clock"
import { makeQueryClient } from "@/client/query-client"
import { useLock } from "@/client/stores/lock"
import { useNotice } from "@/client/stores/notice"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { addOptions, fakePasskeys, useOptions } from "../../../../tests/helpers/passkey"
import { show } from "../../../../tests/helpers/show"
import { accessContracts as routes, type DeviceInList, type PasskeyInList } from "../domain"
import { ChangePinScreen, NewCodesScreen, PrivacyRows } from "."
import { useGate } from "./gate"

const router = vi.hoisted(() => ({ replace: vi.fn<(path: string) => void>() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))

const id = (last: number) => `0199f1c0-0000-7000-8000-00000000000${last}`
const phone: DeviceInList = {
  id: id(1),
  name: "Safari on iPhone",
  lastUsedAt: now(),
  current: true,
}
const laptop: DeviceInList = { ...phone, id: id(2), name: "Chrome on Windows", current: false }
const done = { ok: true } as const

let server: ReturnType<typeof fakeServer>
let passkeys: ReturnType<typeof fakePasskeys>
let devices: DeviceInList[]
let keys: PasskeyInList[]
let hasFresh: boolean

const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const start = (what = <PrivacyRows />) => {
  show(<QueryClientProvider client={makeQueryClient()}>{what}</QueryClientProvider>)
}
/** Lets a sensitive action through once after each check, as the server does. */
const once = (then: () => void) => () => {
  if (!hasFresh) return refuse("needs_fresh", "Check that it is you.")
  hasFresh = false
  then()
  return done
}

beforeEach(() => {
  router.replace.mockClear()
  useGate.setState(useGate.getInitialState(), true)
  useLock.setState({ state: "open" })
  useNotice.setState({ notice: null })
  passkeys = fakePasskeys()
  devices = [phone, laptop]
  keys = [{ id: id(3), name: "Safari on iPhone", lastUsedAt: null }]
  hasFresh = false
  server = fakeServer()
  server.on(routes.devices, () => devices)
  server.on(routes.passkeys, () => keys)
  server.on(routes.startFresh, () => useOptions)
  server.on(routes.finishFresh, () => {
    hasFresh = true
    return done
  })
  server.on(routes.startAddPasskey, () => addOptions)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("devices", () => {
  beforeEach(async () => {
    server.on(routes.signOutDevice, ({ id: gone }) => {
      devices = devices.filter((one) => one.id !== gone)
      return done
    })
    server.on(routes.signOut, () => done)
    start()
    await userEvent.click(button(/^Signed-in devices\s*2$/))
    await expect.element(page.getByRole("dialog", { name: "Signed-in devices" })).toBeVisible()
  })

  it("signs out another one, and says which one this is", async () => {
    await expect.element(page.getByText("This device")).toBeVisible()
    await userEvent.click(button("Sign out Chrome on Windows"))
    await expect.poll(() => button("Sign out Chrome on Windows").elements()).toEqual([])
    expect(server.asked(routes.signOutDevice)).toEqual([{ id: laptop.id }])
    expect(useLock.getState().state).toBe("open")
    // Any passkey would be asked for in vain: an unlocked device may do this.
    expect(passkeys.asked).toEqual([])
  })

  it("closes the app when it signs out this one, in every tab", async () => {
    const other = new BroadcastChannel("access")
    const heard = vi.fn()
    other.addEventListener("message", heard)
    await userEvent.click(button("Sign out Safari on iPhone"))
    await expect.poll(() => useLock.getState().state).toBe("signed_out")
    expect(server.asked(routes.signOut)).toHaveLength(1)
    await vi.waitFor(() => {
      expect(heard).toHaveBeenCalledOnce()
    })
    other.close()
  })

  it("says why one could not be signed out", async () => {
    server.on(routes.signOutDevice, () => refuse("busy", "The app is busy. Try again."))
    await userEvent.click(button("Sign out Chrome on Windows"))
    await expect.element(page.getByText("The app is busy. Try again.")).toBeVisible()
    await expect.element(button("Sign out Chrome on Windows")).toBeEnabled()
  })

  it("locks when the server says that this device is locked", async () => {
    server.on(routes.signOutDevice, () => refuse("locked", "Unlock the app."))
    await userEvent.click(button("Sign out Chrome on Windows"))
    await expect.poll(() => useLock.getState().state).toBe("locked")
  })
})

describe("passkeys", () => {
  const open = async () => {
    start()
    await userEvent.click(button(/^Passkeys\s*\d$/))
    await expect.element(page.getByRole("dialog", { name: "Passkeys" })).toBeVisible()
  }
  const add = "Add a passkey"

  it("suggests a second one, and does not offer to remove the only one", async () => {
    await open()
    await expect.element(page.getByText("Not used yet")).toBeVisible()
    await expect.element(page.getByText(/^One is enough, two are safer\./)).toBeVisible()
    expect(button(/^Remove/).elements()).toEqual([])
  })

  it("adds one after a check, and asks only for what is left when the browser refused", async () => {
    server.on(
      routes.addPasskey,
      once(() => {
        keys = [...keys, { id: id(4), name: "Chrome on Mac", lastUsedAt: null }]
      }),
    )
    server.on(routes.startAddPasskey, () => {
      passkeys.refuse("NotAllowedError")
      return addOptions
    })
    await open()
    await userEvent.click(button(add))
    await expect.element(page.getByText("That did not work. Try again.")).toBeVisible()
    expect(passkeys.asked).toHaveLength(2)

    server.on(routes.startAddPasskey, () => {
      passkeys.refuse(undefined)
      return addOptions
    })
    await userEvent.click(button(add))
    await expect.element(page.getByText("Chrome on Mac")).toBeVisible()
    // One more for the new passkey, and none for the check.
    expect(passkeys.asked).toHaveLength(3)
    expect(page.getByText(/two are safer/).elements()).toEqual([])
  })

  it("removes one of several, always after a check", async () => {
    keys = [...keys, { id: id(4), name: "Chrome on Mac", lastUsedAt: null }]
    // From something else that somebody did not finish.
    hasFresh = true
    server.on(
      routes.removePasskey,
      once(() => {
        keys = keys.slice(0, 1)
      }),
    )
    await open()
    await userEvent.click(button("Remove Chrome on Mac"))
    await expect.poll(() => page.getByText("Chrome on Mac").elements()).toEqual([])
    expect(server.asked(routes.removePasskey)).toEqual([{ id: id(4) }])
    expect(passkeys.asked).toHaveLength(1)
  })

  it("keeps it when the check was cancelled", async () => {
    keys = [...keys, { id: id(4), name: "Chrome on Mac", lastUsedAt: null }]
    passkeys.refuse("NotAllowedError")
    await open()
    await userEvent.click(button("Remove Chrome on Mac"))
    await expect.element(page.getByText("That did not work. Try again.")).toBeVisible()
    expect(server.asked(routes.removePasskey)).toEqual([])
  })
})

it("says why the lists are not there, and reads them again", async () => {
  server.on(routes.devices, () => refuse("rule", "Not now."))
  start()
  await userEvent.click(button(/^Signed-in devices$/))
  await expect.element(page.getByText("Not now.")).toBeVisible()
  server.on(routes.devices, () => devices)
  await userEvent.click(button("Try again"))
  await expect.element(page.getByText("Chrome on Windows")).toBeVisible()
})

describe("on a screen of its own", () => {
  it("changes the MPIN after a check, and says so", async () => {
    server.on(
      routes.setPin,
      once(() => undefined),
    )
    start(<ChangePinScreen />)
    expect(page.getByText(/^Step/).elements()).toEqual([])
    await expect.element(page.getByRole("link", { name: "Back" })).toBeVisible()
    await userEvent.keyboard("485173")
    await expect.element(page.getByText(/Type it again/)).toBeVisible()
    await userEvent.keyboard("485173")
    await expect.poll(() => router.replace.mock.calls).toEqual([["/settings/privacy"]])
    expect(useNotice.getState().notice?.message).toBe("MPIN changed")
    expect(passkeys.asked).toHaveLength(1)
  })

  it("closes the app when it was locked meanwhile", async () => {
    server.on(routes.setPin, () => refuse("locked", "Unlock the app."))
    start(<ChangePinScreen />)
    await userEvent.keyboard("485173")
    await expect.element(page.getByText(/Type it again/)).toBeVisible()
    await userEvent.keyboard("485173")
    await expect.poll(() => useLock.getState().state).toBe("locked")
  })

  it("offers no way back once new codes are there, as the old ones are gone", async () => {
    server.on(routes.newCodes, () => ({ codes: ["TEST AAAA TEST AAAA"], version: 3 }))
    server.on(routes.codesSaved, () => done)
    start(<NewCodesScreen />)
    await expect.element(page.getByRole("link", { name: "Back" })).toBeVisible()
    await userEvent.click(button("Show new codes"))
    await expect.element(page.getByText("TEST AAAA TEST AAAA")).toBeVisible()
    expect(page.getByRole("link", { name: "Back" }).elements()).toEqual([])
    await userEvent.click(page.getByText("I have saved these"))
    await userEvent.click(button("Continue"))
    await expect.poll(() => router.replace.mock.calls).toEqual([["/settings/privacy"]])
  })
})
