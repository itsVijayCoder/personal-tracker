"use client"

import { useQueryClient } from "@tanstack/react-query"
import { usePathname, useRouter } from "next/navigation"
import { type ReactNode, useEffect, useRef } from "react"
import { followDays } from "@/client/day-turn"
import { useLock } from "@/client/stores/lock"
import { useAnswer } from "@/client/use-answer"
import { SkyCover, SkyScreen } from "@/components/patterns/sky-screen"
import { hideUntilKnown, takeStored } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import { settingsContracts } from "@/modules/settings/domain"
import { askState, followLock, useGate } from "./gate"
import { LockScreen } from "./lock-screen"
import { placeFor } from "./place"
import { stayOpen } from "./stay-open"

/**
 * Around every page. The page is there only while the server says that this device may see it. When
 * the app locks, the page is taken away, not covered: nothing can read it, reach it or find it.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const router = useRouter()
  const path = usePathname()
  const { access, covered } = useGate()
  const isOpen = useLock(({ state }) => state === "open")
  const place = placeFor(access, path)
  const shows = place === path && (isOpen || access.is !== "unlocked")

  useEffect(() => followLock(client), [client])
  useEffect(() => {
    if (place !== null && place !== path) router.replace(place)
  }, [place, path, router])

  const wasLocked = useRef(false)
  useEffect(() => {
    if (access.is === "locked") wasLocked.current = true
    if (!shows || !wasLocked.current) return
    wasLocked.current = false
    document.getElementById("content")?.focus({ preventScroll: true })
  }, [access.is, shows])

  return (
    <>
      <SkyCover on={covered || !shows} />
      {access.is === "locked" ? (
        <main className="relative z-50">
          <LockScreen {...access} />
        </main>
      ) : access.is === "unreachable" ? (
        <main className="relative z-50">
          <SkyScreen
            title="Hello again"
            note="Your figures need a connection."
            horizon
            foot={
              <div className="text-center">
                <p role="alert" className="mb-4">
                  {access.why}
                </p>
                <Button size="wide" onClick={() => void askState(client)}>
                  Try again
                </Button>
              </div>
            }
          />
        </main>
      ) : shows ? (
        <>
          {children}
          {access.is === "unlocked" && <StayOpen />}
        </>
      ) : (
        <main>
          <title>Personal tracker</title>
          <p role="status" className="sr-only">
            Opening the app…
          </p>
        </main>
      )}
    </>
  )
}

/**
 * Reports to the server while somebody is there, follows the days, and takes over the look that was
 * chosen, also on another device. Draws nothing.
 */
function StayOpen() {
  const client = useQueryClient()
  const settings = useAnswer(settingsContracts.get, {})
  const rules = useRef<Parameters<typeof stayOpen>[1]>(() => ({ lockAfter: null, cover: true }))
  useEffect(() => {
    rules.current = () => ({
      lockAfter: settings.is === "there" ? settings.data.lockAfter : null,
      cover: settings.is !== "there" || settings.data.cover,
    })
  }, [settings])
  const chosen = settings.is === "there" ? settings.data : undefined
  useEffect(() => {
    if (!useGate.getState().knowsLook) hideUntilKnown()
  }, [])
  useEffect(() => {
    if (chosen === undefined) return
    takeStored(chosen)
    useGate.setState({ knowsLook: true })
  }, [chosen])
  useEffect(() => stayOpen(client, () => rules.current()), [client])
  useEffect(() => followDays(client), [client])
  return null
}
