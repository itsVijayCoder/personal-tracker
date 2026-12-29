import type { QueryClient } from "@tanstack/react-query"
import { create } from "zustand"
import { ApiError, call } from "@/client/api"
import { closeApp } from "@/client/changes"
import { useLock } from "@/client/stores/lock"
import { accessContracts, type NewCodes } from "../domain"
import { isAskingForPasskey, reasonOf } from "./passkeys"
import type { Access } from "./place"

interface Gate {
  access: Access
  /** Hides the page while the app is put away, so that the list of open apps shows no figures. */
  covered: boolean
  /** Somebody has just come, so the lock asks for the passkey without being pressed. */
  asksAtOnce: boolean
  /** Codes that were just made. Kept nowhere else, and gone with a lock. */
  codes: NewCodes | null
  /** The settings were read since the app was opened, so this device knows whether to hide amounts. */
  knowsLook: boolean
  /** The server has not heard yet that this device was locked here. */
  untold: boolean
  /** Counts the questions, as only the answer to the last one is true. */
  asked: number
}

export const useGate = create<Gate>()(() => ({
  access: { is: "asking" },
  covered: false,
  asksAtOnce: false,
  codes: null,
  knowsLook: false,
  untold: false,
  asked: 0,
}))

let channel: BroadcastChannel | undefined
/** The other tabs of this browser. They share its session, and one that lies open asks for nothing. */
const tabs = () => (channel ??= new BroadcastChannel("access"))

/** Has each of them ask the server what it may show, so it is said after the server was told. */
export const tellTabs = (): void => {
  tabs().postMessage("closed")
}

async function answer(): Promise<Access> {
  try {
    if (useGate.getState().untold) {
      await call(accessContracts.lock, {}, { keepalive: true })
        .catch((error: unknown) => {
          if (!(error instanceof ApiError && error.code === "signed_out")) throw error
        })
        .finally(tellTabs)
      useGate.setState({ untold: false })
    }
    return await call(accessContracts.state, {})
  } catch (error) {
    return { is: "unreachable", why: reasonOf(error) }
  }
}

/** Asks the server where this device stands, and opens the app if it is unlocked. */
export async function askState(client: QueryClient): Promise<void> {
  const asked = useGate.getState().asked + 1
  useGate.setState({ asked })
  const access = await answer()
  if (useGate.getState().asked !== asked) return
  useGate.setState({ access })
  if (access.is !== "unlocked") return
  useLock.setState({ state: "open" })
  // Whatever is on screen was emptied by the lock, and may have changed since.
  void client.invalidateQueries()
}

/** Covers the app and empties its memory at once, also without a connection. Then tells the server. */
export function lockNow(client: QueryClient, { asksAtOnce = false } = {}): void {
  useGate.setState({ untold: true, asksAtOnce })
  closeApp(client, "locked")
}

/** Follows the lock: whatever closes the app, the server is asked what may be shown instead. */
export function followLock(client: QueryClient): () => void {
  const isHidden = () => document.visibilityState === "hidden"
  useGate.setState({ asksAtOnce: !isHidden() })
  void askState(client)
  const stop = useLock.subscribe(({ state }) => {
    if (state === "open") return
    // Not `signed_out` yet: unlocking in another tab changes the token, and this tab was only late.
    useGate.setState({ access: { is: "asking" }, codes: null, knowsLook: false })
    void askState(client)
  })
  const askAgain = () => {
    if (useGate.getState().access.is !== "unlocked") void askState(client)
  }
  let away = false
  const turn = () => {
    if (isHidden()) away = !isAskingForPasskey()
    if (isHidden() || !away) return
    away = false
    if (useGate.getState().access.is !== "unlocked") useGate.setState({ asksAtOnce: true })
    askAgain()
  }
  const hear = () => {
    if (useGate.getState().access.is === "unlocked") closeApp(client, "signed_out")
  }
  tabs().addEventListener("message", hear)
  window.addEventListener("online", askAgain)
  document.addEventListener("visibilitychange", turn)
  return () => {
    stop()
    tabs().removeEventListener("message", hear)
    window.removeEventListener("online", askAgain)
    document.removeEventListener("visibilitychange", turn)
  }
}
