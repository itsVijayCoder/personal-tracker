"use client"

import { useSyncExternalStore } from "react"
import { looks } from "@/components/preferences/looks"
import { setPreferences, usePreferences } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import { entries } from "./entries"

const nothingToWatch = () => () => undefined

/**
 * Every pattern in every state, for development and tests. Drawn in the browser only, as in the
 * app, where a page holds no data when it arrives.
 */
export default function GalleryPage() {
  const inTheBrowser = useSyncExternalStore(
    nothingToWatch,
    () => true,
    () => false,
  )
  const { theme, hidden } = usePreferences()

  return (
    <main className="mx-auto max-w-180 px-5 pt-8 pb-30">
      <h1 className="font-display text-3xl">Gallery</h1>
      <div className="my-5 flex flex-wrap gap-2">
        {looks.theme.map((choice) => (
          <Button
            key={choice}
            variant={choice === theme ? "default" : "secondary"}
            aria-pressed={choice === theme}
            onClick={() => {
              setPreferences({ theme: choice })
            }}
          >
            {choice}
          </Button>
        ))}
        <Button
          variant={hidden ? "default" : "secondary"}
          aria-pressed={hidden}
          onClick={() => {
            setPreferences({ hidden: !hidden })
          }}
        >
          hide amounts
        </Button>
      </div>
      {inTheBrowser &&
        entries.map(({ name, states }) => (
          <section key={name} id={name} aria-labelledby={`${name}-title`} className="mt-12">
            <h2 id={`${name}-title`} className="text-lg font-bold">
              {name}
            </h2>
            {Object.entries(states).map(([state, State]) => (
              <div key={state} data-state-of={name} className="mt-5">
                <p className="mb-2 text-xs text-muted-foreground">{state}</p>
                <State />
              </div>
            ))}
          </section>
        ))}
    </main>
  )
}
