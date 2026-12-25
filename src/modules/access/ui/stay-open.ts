import type { QueryClient } from "@tanstack/react-query"
import { call } from "@/client/api"
import { lockIfTold } from "@/client/changes"
import { now } from "@/client/clock"
import { accessContracts, LIMITS, type LockAfter, minutes } from "../domain"
import { lockNow, useGate } from "./gate"
import { isAskingForPasskey } from "./passkeys"

interface Rules {
  /** Nothing while the settings are not there. The server knows it in any case. */
  lockAfter: LockAfter | null
  /** Hide the page as soon as the app is left. */
  cover: boolean
}

const signsOfLife = ["pointerdown", "pointermove", "touchmove", "wheel", "scroll", "keydown"]
const idle = minutes(LIMITS.idleMinutes)

/**
 * While the app is open: tells the server that somebody is there, and locks when nobody is. The
 * server decides the same from its own clock. This one is for the screen, which it cannot reach.
 */
export function stayOpen(client: QueryClient, rules: () => Rules): () => void {
  const stop = new AbortController()
  let touched = now()
  let left: number | null = null
  let next: ReturnType<typeof setTimeout> | undefined

  const report = () => {
    const sinceTouch = Math.max(0, now() - touched)
    call(accessContracts.touch, { sinceTouch }, { keepalive: true }).then(
      () => {
        useGate.setState({ asksAtOnce: false })
      },
      // Without a connection the figures stay. The next report tries again.
      (error: unknown) => lockIfTold(client, error),
    )
  }
  const wait = () => {
    clearTimeout(next)
    const untilIdle = Math.max(0, touched + idle - now())
    next = setTimeout(tick, Math.min(untilIdle, LIMITS.reportSeconds * 1000))
  }
  /** Whatever happens until the page has gone is no sign of life any more. */
  const lock = (as?: { asksAtOnce: boolean }) => {
    stop.abort()
    clearTimeout(next)
    lockNow(client, as)
  }
  const isIdle = () => now() - touched >= idle
  const tick = () => {
    if (isIdle()) {
      lock()
      return
    }
    report()
    wait()
  }

  const touch = () => {
    // A computer that slept ran no timer, so the first movement may come before it.
    if (isIdle()) lock({ asksAtOnce: true })
    else touched = now()
  }
  const uncover = () => {
    useGate.setState({ covered: false })
  }
  const leave = () => {
    if (left !== null || isAskingForPasskey()) return
    left = now()
    clearTimeout(next)
    const { lockAfter, cover } = rules()
    if (cover) useGate.setState({ covered: true })
    if (lockAfter === 0) lock()
    // The time away counts from here.
    else report()
  }
  const comeBack = () => {
    uncover()
    if (left === null) return
    const away = now() - left
    left = null
    const { lockAfter } = rules()
    if (isIdle() || (lockAfter !== null && away >= minutes(lockAfter))) {
      lock({ asksAtOnce: true })
      return
    }
    touch()
    // If the server says that it was too long, the lock asks at once.
    useGate.setState({ asksAtOnce: true })
    tick()
  }
  const turn = () => {
    if (document.visibilityState === "hidden") leave()
    else comeBack()
  }
  /* A phone takes the picture for its list of apps before it hides the page, but after this. */
  const blur = () => {
    if (rules().cover && !isAskingForPasskey() && matchMedia("(pointer: coarse)").matches) {
      useGate.setState({ covered: true })
    }
  }

  const quietly = { capture: true, passive: true, signal: stop.signal }
  for (const sign of signsOfLife) window.addEventListener(sign, touch, quietly)
  document.addEventListener("visibilitychange", turn, { signal: stop.signal })
  window.addEventListener("pagehide", leave, { signal: stop.signal })
  window.addEventListener("pageshow", turn, { signal: stop.signal })
  window.addEventListener("blur", blur, { signal: stop.signal })
  window.addEventListener("focus", uncover, { signal: stop.signal })
  tick()
  return () => {
    stop.abort()
    clearTimeout(next)
    uncover()
  }
}
