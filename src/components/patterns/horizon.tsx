"use client"

import { cn } from "cn"
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import type { Area } from "@/shared/area"
import { followFinger } from "./drag"
import { dayAt, heights, type Room, steppedLine, xOf } from "./horizon-line"
import { glide, springTo, timeFor } from "./moves"
import { SkyFrame } from "./sky-frame"

/** A day on the line. */
export interface HorizonDay {
  /** How high it stands. Below zero it is under a line of its own. */
  amount: number
  /** The same with what is waited for, drawn lighter where it differs. */
  withAwaited: number
  /** How warm the sky is while it is chosen, from 0 for clear to 1. */
  sky: number
  /** What a screen reader says of it: "Tuesday 29 December, ₹18,400". */
  name: string
  /** Under the line, for a few of them: "1 Jan". */
  label?: string
  /** Something ends or returns on it. */
  dots?: readonly Area[]
}

interface HorizonProps {
  /** What it shows, for a screen reader. */
  title: string
  days: readonly HorizonDay[]
  /** The chosen day, counted from today. */
  value: number
  onChange: (day: number) => void
  /** An amount that stands across all days, with its name. */
  guide?: { amount: number; label: string } | undefined
  /** What to do with it, until somebody has done it. */
  hint: string
  isHintShown: boolean
  /** The figure and its words, in the sky above the line. */
  children: ReactNode
}

/** The first time the line rises out of a flat one. Later it goes over to what is new. */
const times = { first: 900, change: 700 }
/** A hundredth of a day stands still. */
const near = 0.004
/** The height of a step belongs to its later day, also a hair before it. */
const hair = 0.05

const dotColours: Record<Area, string> = {
  money: "fill-money",
  health: "fill-health",
  ideas: "fill-ideas",
  documents: "fill-documents",
}
const arrows: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
}

/** How large the drawing is. Nothing is drawn before that is known. */
function useRoom(place: React.RefObject<HTMLElement | null>): Room | null {
  const [room, setRoom] = useState<Room | null>(null)
  useLayoutEffect(() => {
    const element = place.current
    if (element === null) return
    const measure = () => {
      setRoom({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [place])
  return room
}

/**
 * Thirty days as a line of steps under the sky. A finger drags through them, a tap or a key chooses
 * one. While it moves, only what is chosen is placed anew: the marker, its glow and the warmth of
 * the sky. The line itself is drawn when its figures change.
 */
export function Horizon({
  title,
  days,
  value,
  onChange,
  guide,
  hint,
  isHintShown,
  children,
}: HorizonProps) {
  const chart = useRef<HTMLDivElement>(null)
  const sky = useRef<HTMLDivElement>(null)
  const glow = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const ground = useRef<SVGPathElement>(null)
  const awaited = useRef<SVGPathElement>(null)
  const dots = useRef<SVGGElement>(null)
  const room = useRoom(chart)

  /** Where things are on the screen at this moment, in days and in px. */
  const now = useRef({
    ...{ day: value, isHeld: false },
    tops: [] as readonly number[],
    skies: [] as readonly number[],
  })
  /** The day that the page shows, as far as is known here. */
  const shown = useRef(value)
  const stop = useRef<() => void>(undefined)

  const last = days.length - 1
  const waits = days.some(({ amount, withAwaited }) => amount !== withAwaited)
  const every = days.flatMap(({ amount, withAwaited }) => [amount, withAwaited])
  const top = room && heights(guide ? [...every, guide.amount] : every, room)
  const isBelowZero = every.some((amount) => amount < 0)

  const tint = () => {
    const { day, skies } = now.current
    sky.current?.style.setProperty("--warmth", String(skies[Math.round(day)] ?? 0))
  }
  const place = () => {
    const { day, tops } = now.current
    tint()
    if (room === null) return
    const at = Math.floor(day + hair)
    const where = `translate(${String(xOf(day, room, last))}px, ${String(tops[at] ?? 0)}px)`
    if (marker.current) marker.current.style.transform = where
    if (glow.current) glow.current.style.transform = where
  }

  /** The line, and what stands on it, at some heights. */
  const draw = (tops: readonly number[]) => {
    if (room === null) return
    now.current.tops = tops
    const path = steppedLine(tops.slice(0, days.length), room)
    line.current?.setAttribute("d", path)
    ground.current?.setAttribute("d", `${path}V${String(room.height)}H0Z`)
    awaited.current?.setAttribute("d", steppedLine(tops.slice(days.length), room))
    for (const dot of dots.current?.children ?? []) {
      const [day, above] = [
        Number(dot.getAttribute("data-day")),
        Number(dot.getAttribute("data-above")),
      ]
      dot.setAttribute("cy", String((tops[day] ?? 0) - above * 13))
    }
    place()
  }

  /**
   * Safe to spend can change when no day does, and the sky with it. Kept apart from the line, so that
   * a line on its way has the sky of now too.
   */
  const skies = JSON.stringify(days.map((day) => day.sky))
  const recolour = useEffectEvent(() => {
    now.current.skies = days.map((day) => day.sky)
    tint()
  })
  useLayoutEffect(() => {
    recolour()
  }, [skies])

  const target = top && [
    ...days.map(({ amount }) => top(amount)),
    ...(waits ? days.map(({ withAwaited }) => top(withAwaited)) : []),
  ]
  /** Only figures move the line, and a new size of the window puts it there. */
  const figures = JSON.stringify([every, guide?.amount])
  const drawnFor = useRef("")

  const redraw = useEffectEvent(() => {
    if (target === null || room === null || line.current === null) return
    const { tops } = now.current
    const isNew = tops.length === 0
    const isOther = drawnFor.current !== figures
    drawnFor.current = figures
    if (!isNew && !isOther) {
      draw(target)
      return
    }
    const from = target.map((to, day) => (isNew ? target[0] : tops[day]) ?? to)
    // Before the first frame, or the page would show the end of the way first.
    draw(from)
    return glide(timeFor(line.current, isNew ? times.first : times.change), (way) => {
      draw(target.map((to, day) => to - (to - (from[day] ?? to)) * (1 - way)))
    })
  })
  useLayoutEffect(() => redraw(), [figures, room])

  /** Puts the marker somewhere. */
  const put = (day: number) => {
    now.current.day = day
    place()
  }

  /** Puts it somewhere and says so when that is another day. */
  const choose = (day: number) => {
    put(day)
    const chosen = Math.min(last, Math.max(0, Math.round(day)))
    if (chosen === shown.current) return
    shown.current = chosen
    // Not on every phone. A tick for each day, as on a dial.
    if (now.current.isHeld && "vibrate" in navigator) navigator.vibrate(4)
    // In the same frame, so that the figure is never a day behind the finger.
    flushSync(() => {
      onChange(chosen)
    })
  }

  const swingTo = (day: number, draw: (day: number) => void) => {
    if (chart.current === null) return
    stop.current?.()
    stop.current = springTo(
      chart.current,
      { from: now.current.day, to: day, velocity: 0, near },
      draw,
    )
  }

  // Chosen somewhere else, as by "Back to today". The page shows that day already.
  const follow = useEffectEvent((day: number) => {
    if (day === shown.current) return
    shown.current = day
    swingTo(day, put)
  })
  useEffect(() => {
    follow(value)
  }, [value])
  useEffect(() => () => stop.current?.(), [])

  const press = (event: PointerEvent<HTMLElement>) => {
    const { current: element } = chart
    if (element === null || room === null) return
    if (event.target instanceof Element && event.target.closest("button, a")) return
    const { left } = element.getBoundingClientRect()
    const under = (x: number) => dayAt(x - left, room, last)
    const release = () => {
      now.current.isHeld = false
    }
    followFinger(event, {
      start: () => {
        stop.current?.()
        now.current.isHeld = true
      },
      move: ({ x }) => {
        choose(under(x))
      },
      drop: () => {
        release()
        swingTo(Math.round(now.current.day), choose)
      },
      cancel: () => {
        release()
        swingTo(Math.round(now.current.day), choose)
      },
      tap: (x) => {
        swingTo(Math.round(under(x)), choose)
      },
    })
  }

  // A key is pressed many times in a row, so nothing swings behind it.
  const pressKey = (event: KeyboardEvent) => {
    const { key } = event
    const by = arrows[key]
    const to = key === "Home" ? 0 : key === "End" ? last : by === undefined ? null : value + by
    if (to === null) return
    event.preventDefault()
    stop.current?.()
    choose(Math.min(last, Math.max(0, to)))
  }

  const x = (day: number) => (room === null ? 0 : xOf(day, room, last))
  const zero = top?.(0) ?? 0
  const guideTop = guide && top ? top(guide.amount) : 0
  /** Where the name of the guide goes, which is below it when nothing else is there. */
  const isTaken = (height: number) => height > guideTop && height < guideTop + 34
  const later = top === null ? [] : days.slice(last / 2).map(({ amount }) => top(amount))
  const isGuideHigh = later.some(isTaken) || (isBelowZero && isTaken(zero))
  // The names stand in the later half, where the line can be lower than what they name.
  const isInSky = (height: number) => later.some((line) => line > height)

  return (
    <SkyFrame sky={sky} header={children} onPointerDown={press}>
      <div
        ref={chart}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={value}
        aria-valuetext={days[value]?.name}
        onKeyDown={pressKey}
        className="relative min-h-60 flex-1 -outline-offset-3 [--ring:var(--on-sky)] wide:min-h-50"
      >
        <div
          ref={glow}
          aria-hidden
          className="pointer-events-none absolute -top-40 -left-40 -z-10 size-80 bg-[radial-gradient(closest-side,var(--sky-glow),transparent)]"
        />
        {room !== null && (
          <svg aria-hidden className="mark absolute inset-0 size-full" data-slot="line">
            <path ref={ground} className="fill-background" />
            {waits && (
              <path
                ref={awaited}
                data-slot="awaited"
                className="fill-none stroke-on-sky stroke-[2.5px] opacity-40"
              />
            )}
            <path
              ref={line}
              className="fill-none stroke-on-sky stroke-[2.5px] [stroke-linejoin:round]"
            />
            {isBelowZero && (
              <g data-slot="zero">
                <line
                  x1={0}
                  x2={room.width}
                  y1={zero}
                  y2={zero}
                  className="stroke-on-sky stroke-1"
                />
                <text
                  x={room.width - x(0)}
                  y={zero + 16}
                  textAnchor="end"
                  className={cn("text-xs", isInSky(zero) ? "fill-on-sky" : "fill-muted-foreground")}
                >
                  Zero
                </text>
              </g>
            )}
            {guide && (
              <g data-slot="guide">
                <line
                  x1={x(0)}
                  x2={x(last)}
                  y1={guideTop}
                  y2={guideTop}
                  className="stroke-muted-foreground stroke-[1.5px] [stroke-dasharray:6_4]"
                />
                <text
                  x={x(last)}
                  y={isGuideHigh ? guideTop - 7 : guideTop + 16}
                  textAnchor="end"
                  className={cn(
                    "text-xs",
                    isInSky(guideTop) ? "fill-on-sky" : "fill-muted-foreground",
                  )}
                >
                  {guide.label}
                </text>
              </g>
            )}
            <g ref={dots}>
              {days.flatMap(({ dots: areas = [] }, day) =>
                areas.map((area, above) => (
                  <circle
                    key={`${String(day)} ${area}`}
                    data-day={day}
                    data-above={above}
                    cx={x(day)}
                    r={5.5}
                    className={cn("stroke-background stroke-2", dotColours[area])}
                  />
                )),
              )}
            </g>
            {days.map(({ label }, day) =>
              label === undefined ? null : (
                <text
                  key={label}
                  x={x(day)}
                  y={room.height - 10}
                  textAnchor={day === 0 ? "start" : "middle"}
                  className="fill-muted-foreground text-xs"
                >
                  {label}
                </text>
              ),
            )}
          </svg>
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 bottom-6.5 overflow-hidden"
        >
          <div
            ref={marker}
            data-slot="marker"
            className="absolute top-0 left-0 will-change-transform"
          >
            <div className="mark absolute -left-[0.75px] h-dvh w-[1.5px] bg-on-sky" />
            <div className="mark absolute -top-3 -left-3 size-6 rounded-full border-3 border-background bg-on-sky" />
          </div>
        </div>
        <p
          aria-hidden
          className={cn(
            "pointer-events-none absolute bottom-7.5 left-11.5 text-xs font-medium text-muted-foreground transition-opacity duration-(--time-dialog)",
            !isHintShown && "opacity-0",
          )}
        >
          {hint} →
        </p>
      </div>
    </SkyFrame>
  )
}
